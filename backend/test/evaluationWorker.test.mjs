import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const DATABASE_URL = process.env.EVALUATION_TEST_DATABASE_URL;
const REDIS_URL = process.env.EVALUATION_TEST_REDIS_URL;

if (process.env.EVALUATION_TEST_CHILD) {
  const { startCandidateEvaluationWorker, stopCandidateEvaluationWorker } = await import('../dist/src/service/queue/candidateEvaluation.worker.js');
  const { candidateEvaluationQueue } = await import('../dist/src/service/queue/candidateEvaluation.queue.js');
  const { prisma } = await import('../dist/src/utils/prismaClient.js');
  const seen = new Set();
  globalThis.fetch = async (request, options) => {
    assert.match(String(request), /^https:\/\/generativelanguage\.googleapis\.com\//);
    const body = JSON.parse(options.body);
    assert.match(body.systemInstruction.parts[0].text, /RUBRIC FOOTNOTES/);
    const { sources } = JSON.parse(body.contents[0].parts[0].text);
    const evidence = sources[0].text;
    process.send({ evidence });
    if (process.env.EVALUATION_TEST_CHILD === 'rate-limit') {
      return Response.json({ error: { message: 'PRIVATE_PROVIDER_ERROR_MARKER' } }, { status: 429 });
    }
    if (evidence.includes('TIMEOUT') && !seen.has(evidence)) {
      seen.add(evidence);
      return new Promise((_, reject) => options.signal.addEventListener('abort', () => {
        reject(new DOMException('PRIVATE_PROVIDER_ERROR_MARKER', 'AbortError'));
      }, { once: true }));
    }
    const eca = [];
    const cca = evidence.includes('INVALID') ? [{
      criterionId: 'CCA-8.1', title: 'Fixture', accomplishmentKey: 'fixture', rationale: 'PRIVATE_RATIONALE_MARKER',
      citations: [{ sourceId: sources[0].id, quote: 'PRIVATE_QUOTE_MARKER' }],
    }] : [];
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({
      summary: 'Synthetic summary', keyInsights: [], growthAreas: [], activityRubric: { eca, cca, reviewNotes: [] },
    }) }] } }] });
  };
  process.once('message', async () => {
    await stopCandidateEvaluationWorker();
    await candidateEvaluationQueue.close();
    await prisma.$disconnect();
    process.disconnect();
  });
  startCandidateEvaluationWorker();
} else {
  test('queued evaluation survives worker restart and handles rate limits, timeouts and invalid citations', {
    skip: DATABASE_URL && REDIS_URL ? false : 'Set EVALUATION_TEST_DATABASE_URL and EVALUATION_TEST_REDIS_URL for the local integration test',
    timeout: 60_000,
  }, async () => {
    for (const url of [DATABASE_URL, REDIS_URL]) {
      assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname), 'Use local test services.');
    }
    const label = randomUUID();
    Object.assign(process.env, {
      DATABASE_URL, REDIS_URL, CANDIDATE_EVALUATION_QUEUE_NAME: `rubric-test-${label}`,
      GEMINI_API_KEY: 'synthetic-only', GEMINI_EVALUATION_TIMEOUT_MS: '200',
    });
    const { prisma } = await import('../dist/src/utils/prismaClient.js');
    const { getCandidateEvaluation } = await import('../dist/src/service/candidateEvaluation.service.js');
    const { candidateEvaluationQueue: queue } = await import('../dist/src/service/queue/candidateEvaluation.queue.js');
    const workers = new Set();
    const requests = [];
    const logs = [];
    let user;
    let workspace;
    const start = (mode) => {
      const child = fork(fileURLToPath(import.meta.url), [], {
        env: { ...process.env, EVALUATION_TEST_CHILD: mode }, execArgv: [], silent: true,
      });
      workers.add(child);
      child.once('exit', () => workers.delete(child));
      child.on('message', ({ evidence }) => requests.push(evidence));
      for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => logs.push(String(chunk)));
      return child;
    };
    const stop = async (child) => {
      if (!workers.has(child)) return;
      const exited = once(child, 'exit');
      child.send('stop');
      const [code] = await exited;
      assert.equal(code, 0, logs.join(''));
    };
    const until = async (condition) => {
      for (let i = 0; i < 180; i += 1) {
        const result = await condition();
        if (result) return result;
        await delay(100);
      }
      assert.fail(logs.join('') || 'Evaluation condition timed out');
    };
    try {
      await queue.waitUntilReady();
      user = await prisma.user.create({ data: {
        name: 'Rubric test fixture', organizationName: 'Test', passwordHash: '!fixture', email: `${label}@example.invalid`,
      } });
      workspace = await prisma.workspace.create({ data: { name: 'Rubric test fixture', slug: label, ownerId: user.id } });
      const membership = { userId: user.id, workspaceId: workspace.id, role: 'admin' };
      const submit = async (evidence) => {
        const row = await prisma.candidate.create({ data: {
          workspaceId: workspace.id, name: 'Rubric fixture', email: `${label}@example.invalid`, board: '', grade10: '', grade12: '',
          gpa: '', degree: '', skills: [], strengths: [], growthAreas: [], achievements: [], activities: [evidence], applicationStatus: 'completed',
        } });
        assert.equal((await getCandidateEvaluation(row.id, membership, true)).state, 'pending');
        return row.id;
      };
      const waitFor = (id, expected) => until(async () => {
        const status = await getCandidateEvaluation(id, membership, false);
        if (status.state === expected) return status;
        assert.equal(status.state, 'pending', logs.join(''));
      });

      const resumed = await submit('PRIVATE_RESTART_EVIDENCE');
      const first = start('rate-limit');
      await until(async () => (await queue.getDelayedCount()) === 1);
      await stop(first);
      const timedOut = await submit('PRIVATE_TIMEOUT_EVIDENCE');
      const invalid = await submit('PRIVATE_INVALID_EVIDENCE');
      const second = start('resume');
      await waitFor(resumed, 'ready');
      assert.equal((await waitFor(timedOut, 'ready')).summary.summary, 'Synthetic summary');
      assert.match((await waitFor(invalid, 'failed')).message, /Evaluation reference/);
      await stop(second);

      // The rate-limited job makes 3 quick tries (generateWithRetry), then 1 after the restart.
      assert.equal(requests.filter((item) => item.includes('RESTART')).length, 4);
      assert.equal(requests.filter((item) => item.includes('TIMEOUT')).length, 2);
      assert.equal(requests.filter((item) => item.includes('INVALID')).length, 1);
      assert.equal((await getCandidateEvaluation(timedOut, membership, true)).state, 'ready');
      const output = logs.join('');
      assert.match(output, /"reason":"rate_limited"/);
      assert.match(output, /"reason":"timeout"/);
      assert.match(output, /"criterionId":"CCA-8\.1","reason":"quote_not_found_in_source"/);
      assert.doesNotMatch(output, /PRIVATE_|synthetic-only/);
    } finally {
      await Promise.allSettled([...workers].map(stop));
      await queue.obliterate();
      await queue.close();
      if (workspace) await prisma.workspace.delete({ where: { id: workspace.id } });
      if (user) await prisma.user.delete({ where: { id: user.id } });
      await prisma.$disconnect();
    }
  });
}
