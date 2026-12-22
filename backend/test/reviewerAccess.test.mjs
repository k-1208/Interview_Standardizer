import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';

const DATABASE_URL = process.env.ACCESS_TEST_DATABASE_URL;
const REDIS_URL = process.env.ACCESS_TEST_REDIS_URL;

test('reviewers view every applicant, change only assigned ones, and cannot touch settings', {
  skip: DATABASE_URL && REDIS_URL ? false : 'Set ACCESS_TEST_DATABASE_URL and ACCESS_TEST_REDIS_URL to local test services',
  timeout: 60_000,
}, async () => {
  for (const url of [DATABASE_URL, REDIS_URL]) {
    assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname), 'Use local test services.');
  }
  const label = randomUUID();
  Object.assign(process.env, {
    DATABASE_URL, REDIS_URL, JWT_SECRET: 'x'.repeat(40),
    AI_PROVIDER: 'openai', OPENAI_API_KEY: 'synthetic-only', OPENAI_BASE_URL: 'https://api.openai.com/v1',
    CANDIDATE_EVALUATION_QUEUE_NAME: `access-test-${label}`,
  });
  const { default: app } = await import('../dist/src/app.js');
  const { signAuthToken } = await import('../dist/src/config/auth.js');
  const { prisma } = await import('../dist/src/utils/prismaClient.js');
  const { candidateEvaluationQueue } = await import('../dist/src/service/queue/candidateEvaluation.queue.js');
  const { noPaperFormsImportQueue } = await import('../dist/src/service/queue/nopaperformsImport.queue.js');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const userIds = [];
  const workspaceIds = [];
  try {
    const user = async (name) => {
      const row = await prisma.user.create({ data: {
        name, organizationName: 'Test', passwordHash: '!', email: `${name}-${label}@example.invalid`,
      } });
      userIds.push(row.id);
      return row;
    };
    const [admin, reviewer] = [await user('admin'), await user('reviewer')];
    const workspace = async (slug, members) => {
      const row = await prisma.workspace.create({ data: {
        name: slug, slug: `${slug}-${label}`, ownerId: admin.id, members: { create: members },
      } });
      workspaceIds.push(row.id);
      return row.id;
    };
    const own = await workspace('own', [{ userId: admin.id, role: 'admin' }, { userId: reviewer.id, role: 'reviewer' }]);
    const other = await workspace('other', [{ userId: admin.id, role: 'admin' }]);
    const candidate = (workspaceId, assignedReviewerId) => prisma.candidate.create({ data: {
      workspaceId, assignedReviewerId, name: 'Fixture', email: 'c@example.invalid', board: '', grade10: '', grade12: '',
      gpa: '', degree: '', skills: [], strengths: [], growthAreas: [], achievements: [], activities: [],
      interviewQuestions: { create: {
        id: `IQ${randomUUID().slice(0, 12)}`, category: 'academic', difficulty: 'easy', question: 'Original?',
        skillEvaluated: 'Curiosity', rationale: 'r', tags: [],
      } },
    }, include: { interviewQuestions: true } });
    const mine = await candidate(own, reviewer.id);
    const unassigned = await candidate(own, null);
    const foreign = await candidate(other, null);

    const call = (as) => async (method, path, body = {}, workspaceId = own) => {
      const url = new URL(`http://127.0.0.1:${server.address().port}/api${path}`);
      if (method === 'GET') url.searchParams.set('workspaceId', workspaceId);
      const response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest',
          Cookie: `token=${signAuthToken({ userId: as.id, email: as.email, tv: as.tokenVersion })}`,
        },
        ...(method === 'GET' ? {} : { body: JSON.stringify({ workspaceId, ...body }) }),
      });
      return { status: response.status, data: (await response.json()).data };
    };
    const asReviewer = call(reviewer);
    const asAdmin = call(admin);

    // Viewing: everything in the workspace, nothing outside it.
    assert.equal((await asReviewer('GET', '/candidates')).data.candidates.length, 2);
    assert.equal((await asReviewer('GET', '/candidates/overview')).data.totals.total, 2);
    assert.equal((await asReviewer('GET', `/candidates/${mine.id}`)).data.candidate.canEdit, true);
    assert.equal((await asReviewer('GET', `/candidates/${unassigned.id}`)).data.candidate.canEdit, false);
    assert.equal((await asAdmin('GET', `/candidates/${unassigned.id}`)).data.candidate.canEdit, true);
    for (const path of ['ai-summary', 'transcript-analysis']) {
      assert.equal((await asReviewer('GET', `/candidates/${unassigned.id}/${path}`)).status, 200, path);
    }
    const questions = await asReviewer('POST', '/ai/questions/generate', { candidateId: unassigned.id });
    assert.equal(questions.data.questions[0].question, 'Original?');
    assert.equal((await asReviewer('GET', `/candidates/${foreign.id}`)).status, 404);
    assert.equal((await asReviewer('GET', '/candidates', {}, other)).status, 403);

    // Changing: assigned applicants only.
    const edits = (row) => [
      ['PATCH', `/candidates/${row.id}/status`, { status: 'reviewed' }],
      ['PATCH', `/ai/questions/${row.interviewQuestions[0].id}`, { question: 'Changed?' }],
    ];
    for (const edit of edits(unassigned)) assert.equal((await asReviewer(...edit)).status, 404, edit[1]);
    for (const edit of edits(mine)) assert.equal((await asReviewer(...edit)).status, 200, edit[1]);
    for (const edit of edits(unassigned)) assert.equal((await asAdmin(...edit)).status, 200, edit[1]);

    // Questions can be regenerated for any applicant in the workspace, but not outside it.
    const regenerate = (row) => asReviewer('POST', '/ai/questions/generate', { candidateId: row.id, regenerate: true });
    const realFetch = globalThis.fetch;
    globalThis.fetch = (url, init) => String(url).includes('api.openai.com')
      ? Promise.resolve(Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ questions: [{ question: 'New?' }] }) } }] }))
      : realFetch(url, init);
    try {
      const fresh = await regenerate(unassigned);
      assert.equal(fresh.status, 200);
      assert.deepEqual(fresh.data.questions.map(({ question }) => question), ['New?']);
      assert.equal((await regenerate(foreign)).status, 404);
    } finally {
      globalThis.fetch = realFetch;
    }

    // Members, settings and admin actions: never.
    for (const [method, path, body] of [
      ['POST', '/user/invite', { email: 'new@example.invalid', role: 'reviewer' }],
      ['GET', `/workspaces/${own}/members/${admin.id}`],
      ['PATCH', `/workspaces/${own}/members/${reviewer.id}`, { role: 'admin' }],
      ['DELETE', `/workspaces/${own}/members/${admin.id}`],
      ['GET', `/workspaces/${own}/api-keys`],
      ['PUT', `/workspaces/${own}/api-keys/openai`, { value: 'x'.repeat(30) }],
      ['DELETE', `/workspaces/${own}/api-keys/openai`],
      ['PUT', `/workspaces/${own}/ai-provider`, { provider: 'openai' }],
      ['PUT', `/workspaces/${own}/ai-model`, { provider: 'openai', model: null }],
      ['GET', `/workspaces/${own}/question-prompt`],
      ['PUT', `/workspaces/${own}/question-prompt`, { prompt: 'x' }],
      ['DELETE', `/workspaces/${own}/question-prompt`],
      ['POST', '/candidates/import/nopaperforms'],
      ['POST', `/candidates/${mine.id}/assign`, { reviewerId: reviewer.id }],
      ['DELETE', `/candidates/${mine.id}`],
    ]) assert.equal((await asReviewer(method, path, body)).status, 403, `${method} ${path}`);
    assert.equal((await asReviewer('GET', '/user/profile')).data.organizationUsers.length, 0);

    // Invited people without an account can create one, once, with the invited email and role.
    const invite = async (fields = {}) => {
      const token = randomUUID();
      await prisma.invitation.create({ data: {
        email: `${token}@example.invalid`, role: 'reviewer', token, workspaceId: own, invitedById: admin.id,
        expiresAt: new Date(Date.now() + 60_000), ...fields,
      } });
      return token;
    };
    const register = (body) => fetch(`http://127.0.0.1:${server.address().port}/api/user/invite/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' }, body: JSON.stringify(body),
    });
    const good = { name: 'New Person', password: 'Str0ng!pass' };
    const token = await invite();
    assert.equal((await register({ ...good, token, password: 'weak' })).status, 400);
    const raced = await Promise.all([1, 2].map(() => register({ ...good, token, role: 'super_admin', email: 'evil@example.invalid' })));
    assert.deepEqual(raced.map(({ status }) => status).sort(), [201, 409]);
    const created = await prisma.user.findUnique({ where: { email: `${token}@example.invalid` }, include: { workspaces: true } });
    userIds.push(created.id);
    assert.deepEqual(created.workspaces.map(({ workspaceId, role }) => [workspaceId, role]), [[own, 'reviewer']]);
    const winner = raced.find(({ status }) => status === 201);
    assert.match(winner.headers.get('set-cookie'), /^token=.+HttpOnly/);
    assert.doesNotMatch(await winner.text(), /passwordHash|tokenVersion/);
    assert.equal((await call(created)('GET', '/candidates')).data.candidates.length, 2);
    assert.equal((await register({ ...good, token })).status, 409);
    assert.equal((await register({ ...good, token: 'unknown' })).status, 404);
    assert.equal((await register({ ...good, token: await invite({ expiresAt: new Date(0) }) })).status, 409);
    assert.equal((await register({ ...good, token: await invite({ email: admin.email }) })).status, 409);
    assert.equal((await register({ ...good, token: await invite({ role: 'super_admin' }) })).status, 400);
  } finally {
    server.close();
    server.closeAllConnections();
    await prisma.interviewQuestion.deleteMany({ where: { candidate: { workspaceId: { in: workspaceIds } } } });
    await prisma.workspace.deleteMany({ where: { id: { in: workspaceIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await Promise.allSettled([candidateEvaluationQueue.close(), noPaperFormsImportQueue.close()]);
    await prisma.$disconnect();
  }
});
