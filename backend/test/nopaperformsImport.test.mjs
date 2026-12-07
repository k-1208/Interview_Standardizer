import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';

const databaseUrl = process.env.IMPORT_TEST_DATABASE_URL;
const redisUrl = process.env.IMPORT_TEST_REDIS_URL;

test('imports 7,000 applications through BullMQ with throttling and saved cursors', {
  skip: databaseUrl && redisUrl ? false : 'Set IMPORT_TEST_DATABASE_URL and IMPORT_TEST_REDIS_URL to local test services',
  timeout: 120_000,
}, async (t) => {
  for (const url of [databaseUrl, redisUrl]) {
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname));
  }
  const slug = randomUUID();
  Object.assign(process.env, {
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    NOPAPERFORMS_ACCESS_KEY: 'synthetic-key',
    NOPAPERFORMS_SECRET_KEY: 'synthetic-secret',
    NOPAPERFORMS_WORKSPACE_SLUG: slug,
    NOPAPERFORMS_FORM_ID: '18810',
    NOPAPERFORMS_IMPORT_QUEUE_NAME: `import-test-${slug}`,
    NOPAPERFORMS_REQUEST_INTERVAL_MS: '1',
  });
  const { prisma } = await import('../dist/src/utils/prismaClient.js');
  const { getNoPaperFormsImportStatus, startNoPaperFormsImport } = await import('../dist/src/service/nopaperformsImport.service.js');
  const { noPaperFormsImportQueue } = await import('../dist/src/service/queue/nopaperformsImport.queue.js');
  const { startNoPaperFormsImportWorker, stopNoPaperFormsImportWorker } = await import('../dist/src/service/queue/nopaperformsImport.worker.js');
  const { getCandidates } = await import('../dist/src/service/candidate.service.js');
  const { emailQueue } = await import('../dist/src/service/queue/email.queue.js');
  const listOffsets = [];
  let throttledAt;
  let firstRequestAfterThrottle;
  let interrupted = false;
  let expired = false;
  const rowCount = 7_000;

  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(url.origin, 'https://api.nopaperforms.io');
    assert.equal(body.form_id, 18810);
    if (url.pathname.endsWith('/getParagraphDetails')) {
      assert.ok(body.paragraph_id.length <= 10);
      return Response.json({ status: true, data: { list: body.paragraph_id.map((id) => ({ id, value: 'Synthetic application response.' })) } });
    }
    assert.ok(url.pathname.endsWith('/list'));
    assert.equal(body.page_size, 100);
    assert.equal(body.filter, undefined);
    const offset = Number(body.page_token ?? 0);
    listOffsets.push(offset);
    if (!throttledAt) {
      throttledAt = Date.now();
      return new Response(null, { status: 429, headers: { 'Retry-After': '2' } });
    }
    firstRequestAfterThrottle ??= Date.now();
    if (offset === 100 && !interrupted) {
      interrupted = true;
      return new Response(null, { status: 403 });
    }
    if (offset === 200 && !expired) {
      expired = true;
      return new Response(null, { status: 400 });
    }
    const size = Math.min(rowCount - offset, body.page_size);
    const list = Array.from({ length: size }, (_, index) => {
      const id = offset + index + 1;
      return {
        lead_id: String(id), application_no: `Application-${id}`,
        form_status: id % 2 ? 'Complete' : 'Incomplete',
        first_name: 'Synthetic applicant', last_name: String(id), email: `application-${id}@example.invalid`,
        field_76583_1_1: 'Mathematics', field_76583_1_2: 100, field_76583_1_3: 89,
        field_91552: id.toString(16).padStart(24, '0'),
        ...(id % 2 ? { field_76698: (rowCount + id).toString(16).padStart(24, '0') } : {}),
      };
    });
    const next_page_token = offset + size < rowCount ? String(offset + size) : '';
    return Response.json({ status: true, data: { list, pagination: { next_page_token } } });
  });

  let user;
  let workspace;
  const waitForState = async (state) => {
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      const status = await getNoPaperFormsImportStatus(workspace.id);
      if (status?.state === state) return status;
      if (status?.state === 'failed') assert.fail(status.message);
      await delay(250);
    }
    assert.fail(`Import did not reach ${state}`);
  };

  try {
    await noPaperFormsImportQueue.waitUntilReady();
    user = await prisma.user.create({ data: {
      name: 'Import test', organizationName: 'Test', passwordHash: '!fixture', email: `${slug}@example.invalid`,
    } });
    workspace = await prisma.workspace.create({ data: { name: 'Import test', slug, ownerId: user.id } });
    await prisma.workspaceMember.create({ data: { userId: user.id, workspaceId: workspace.id, role: 'admin' } });

    const [first, duplicate] = await Promise.all([
      startNoPaperFormsImport(workspace.id, 'all'),
      startNoPaperFormsImport(workspace.id, 'all'),
    ]);
    assert.equal(first.runId, duplicate.runId);
    startNoPaperFormsImportWorker();

    const partial = await waitForState('failed');
    assert.equal(partial.created, 100);
    assert.equal(partial.pages, 1);
    assert.ok(firstRequestAfterThrottle - throttledAt >= 2_000);
    assert.equal(await prisma.candidate.count({ where: { workspaceId: workspace.id } }), 100);

    const resumed = await startNoPaperFormsImport(workspace.id, 'all');
    assert.equal(resumed.runId, first.runId);
    const completed = await waitForState('completed');
    assert.equal(completed.created, rowCount);
    assert.equal(completed.unchanged, 200);
    assert.equal(completed.updated, 0);
    assert.equal(completed.skipped, 0);
    assert.equal(completed.restarted, true);
    assert.equal(completed.fetched, rowCount + 200);
    assert.deepEqual(listOffsets.slice(0, 7), [0, 0, 100, 100, 200, 0, 100]);

    const started = performance.now();
    const list = await getCandidates({ userId: user.id, workspaceId: workspace.id });
    const queryMilliseconds = Math.round(performance.now() - started);
    const json = JSON.stringify(list);
    assert.equal(list.candidates.length, rowCount);
    assert.equal(list.candidates.filter(({ applicationStatus }) => applicationStatus === 'completed').length, rowCount / 2);
    assert.ok(list.candidates.every(({ applicationNumber }) => applicationNumber));
    t.diagnostic(`Candidates query and projection: ${queryMilliseconds} ms; ${Buffer.byteLength(json)} JSON bytes; ${gzipSync(json).length} gzip bytes.`);
  } finally {
    await stopNoPaperFormsImportWorker();
    await noPaperFormsImportQueue.obliterate({ force: true });
    await noPaperFormsImportQueue.close();
    await emailQueue.close();
    if (workspace) await prisma.workspace.delete({ where: { id: workspace.id } });
    if (user) await prisma.user.delete({ where: { id: user.id } });
    await prisma.$disconnect();
  }
});
