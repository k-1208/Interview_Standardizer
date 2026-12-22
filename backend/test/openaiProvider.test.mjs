import assert from 'node:assert/strict';
import test from 'node:test';
import { buildChatRequest, createOpenAIModel, OpenAIApiError, OpenAITimeoutError, toJsonSchema } from '../dist/src/config/openai.js';
import { aiHttpError, generateWithRetry, isAiTimeout, isQuotaExhausted } from '../dist/src/config/gemini.js';

const schema = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: { difficulty: { type: 'string', format: 'enum', enum: ['easy', 'hard'] } },
        required: ['difficulty'],
      },
    },
  },
  required: ['questions'],
};

test('translates a Gemini-shaped request to Chat Completions', () => {
  const body = buildChatRequest('gpt-4.1-mini', {
    systemInstruction: 'Return JSON.',
    contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 100, responseMimeType: 'application/json', responseSchema: schema },
  });
  assert.deepEqual(body.messages, [{ role: 'system', content: 'Return JSON.' }, { role: 'user', content: 'hello' }]);
  assert.equal(body.temperature, 0.2);
  assert.equal(body.max_completion_tokens, 100);
  assert.equal(body.response_format.type, 'json_schema');
  const item = body.response_format.json_schema.schema.properties.questions.items.properties.difficulty;
  assert.deepEqual(item, { type: 'string', enum: ['easy', 'hard'] });
});

test('reasoning models get reasoning_effort, not temperature; JSON mode gets a JSON hint', () => {
  const body = buildChatRequest('gpt-5-mini', {
    contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
    generationConfig: { temperature: 0.2, responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'low' } },
  });
  assert.equal(body.temperature, undefined);
  assert.equal(body.reasoning_effort, 'low');
  assert.deepEqual(body.response_format, { type: 'json_object' });
  assert.match(body.messages[0].content, /JSON/);
  assert.deepEqual(buildChatRequest('gpt-4o', 'plain prompt').messages, [{ role: 'user', content: 'plain prompt' }]);
});

test('GPT-6 models are reasoning models: no temperature, low effort by default', () => {
  for (const model of ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.2-sol', 'gpt-6.3-astra']) {
    const body = buildChatRequest(model, {
      contents: [{ role: 'user', parts: [{ text: 'hello' }] }], generationConfig: { temperature: 0.2 },
    });
    assert.equal('temperature' in body, false, model);
    assert.equal(body.reasoning_effort, 'low', model);
  }
});

test('nullable schema fields become a type union', () => {
  assert.deepEqual(toJsonSchema({ type: 'string', nullable: true }), { type: ['string', 'null'] });
});

const withFetch = async (impl, fn) => {
  const original = globalThis.fetch;
  globalThis.fetch = impl;
  try { return await fn(); } finally { globalThis.fetch = original; }
};
const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers });

test('returns text, usage and finish reason in the shape the app reads', async () => {
  await withFetch(async (url, init) => {
    assert.match(String(url), /\/chat\/completions$/);
    assert.equal(init.headers.Authorization, 'Bearer sk-test');
    return json(200, {
      choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 },
    });
  }, async () => {
    const { response } = await createOpenAIModel({ apiKey: 'sk-test', model: 'gpt-4o' }).generateContent('hi');
    assert.equal(response.text(), '{"ok":true}');
    assert.equal(response.candidates[0].finishReason, 'STOP');
    assert.equal(response.usageMetadata.promptTokenCount, 12);
  });
});

test('maps OpenAI errors to clear messages; quota exhaustion is not retried', async () => {
  const quota = new OpenAIApiError('quota', 429, 'insufficient_quota', null);
  assert.equal(isQuotaExhausted(quota), true);
  assert.match(aiHttpError(quota).message, /no credits/);
  assert.equal(aiHttpError(new OpenAIApiError('bad key', 401, 'invalid_api_key', null)).status, 502);
  assert.equal(aiHttpError(new OpenAIApiError('down', 503, null, null)).status, 503);
  assert.equal(aiHttpError(new OpenAITimeoutError()).status, 504);
  assert.equal(isAiTimeout(new OpenAITimeoutError()), true);

  let calls = 0;
  await withFetch(async () => { calls += 1; return json(429, { error: { message: 'quota', code: 'insufficient_quota' } }); }, async () => {
    await assert.rejects(generateWithRetry(createOpenAIModel({ apiKey: 'k', model: 'gpt-4o' }), 'x', 'test'), OpenAIApiError);
  });
  assert.equal(calls, 1);
});

test('a time limit aborts the request as a timeout', async (t) => {
  // AbortSignal.timeout's timer is unref'd; keep the loop alive as a running server would.
  const keepAlive = setInterval(() => {}, 1_000);
  t.after(() => clearInterval(keepAlive));
  await withFetch((_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(init.signal.reason));
  }), async () => {
    await assert.rejects(createOpenAIModel({ apiKey: 'k', model: 'gpt-4o', timeoutMs: 20 }).generateContent('x'), OpenAITimeoutError);
  });
});

test('a response body that stalls past the time limit is a timeout, not an empty answer', async (t) => {
  const keepAlive = setInterval(() => {}, 1_000);
  t.after(() => clearInterval(keepAlive));
  await withFetch(async (_url, init) => new Response(new ReadableStream({
    start(controller) { init.signal.addEventListener('abort', () => controller.error(init.signal.reason)); },
  })), async () => {
    await assert.rejects(createOpenAIModel({ apiKey: 'k', model: 'gpt-4o', timeoutMs: 20 }).generateContent('x'), OpenAITimeoutError);
  });
});

test('a non-JSON body is an error and keeps the HTTP status of a failed request', async () => {
  for (const [status, expected] of [[200, 502], [404, 404]]) {
    await withFetch(async () => new Response('<html>', { status }), async () => {
      await assert.rejects(createOpenAIModel({ apiKey: 'k', model: 'gpt-4o' }).generateContent('x'), { name: 'OpenAIApiError', status: expected });
    });
  }
});
