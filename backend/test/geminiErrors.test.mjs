import assert from 'node:assert/strict';
import test from 'node:test';
import { GoogleGenerativeAIAbortError, GoogleGenerativeAIFetchError } from '@google/generative-ai';
import { generateWithRetry, geminiHttpError } from '../dist/src/config/gemini.js';
import { isDbId } from '../dist/src/utils/httpError.js';

const dailyQuota = () => new GoogleGenerativeAIFetchError('quota', 429, 'Too Many Requests', [
  { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] },
  { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '35204s' },
]);
const perMinute = () => new GoogleGenerativeAIFetchError('rate', 429, 'Too Many Requests', [
  { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel' }] },
]);
const okResult = { response: { usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 }, text: () => '{}' } };
const fakeModel = (outcomes) => {
  let calls = 0;
  return {
    model: 'models/test',
    get calls() { return calls; },
    async generateContent() {
      const next = outcomes[Math.min(calls++, outcomes.length - 1)];
      if (next instanceof Error) throw next;
      return next;
    },
  };
};

test('daily quota is reported as such and is not retried', async () => {
  const mapped = geminiHttpError(dailyQuota());
  assert.equal(mapped.status, 429);
  assert.match(mapped.message, /daily AI quota/);
  const model = fakeModel([dailyQuota()]);
  await assert.rejects(generateWithRetry(model, 'x', 'test'));
  assert.equal(model.calls, 1);
});

test('per-minute rate limits and outages are retried, then succeed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const model = fakeModel([perMinute(), new GoogleGenerativeAIFetchError('busy', 503), okResult]);
  const pending = generateWithRetry(model, 'x', 'test');
  for (let i = 0; i < 5; i += 1) {
    await Promise.resolve();
    t.mock.timers.tick(10_000);
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(await pending, okResult);
  assert.equal(model.calls, 3);
});

test('maps other provider failures to clear messages', () => {
  assert.equal(geminiHttpError(perMinute()).status, 429);
  assert.equal(geminiHttpError(new GoogleGenerativeAIFetchError('API key not valid. Please pass a valid API key.', 400)).status, 502);
  assert.equal(geminiHttpError(new GoogleGenerativeAIFetchError('denied', 403)).status, 502);
  assert.equal(geminiHttpError(new GoogleGenerativeAIFetchError('down', 503)).status, 503);
  assert.equal(geminiHttpError(new GoogleGenerativeAIAbortError('timeout')).status, 504);
  assert.equal(geminiHttpError(new Error('not an AI error')), null);
});

test('isDbId accepts only Postgres integer ids', () => {
  for (const ok of [1, 42, 2_147_483_647]) assert.equal(isDbId(ok), true);
  for (const bad of [0, -1, 1.5, Number.NaN, 2_147_483_648, 1e12, '5', null, undefined]) assert.equal(isDbId(bad), false);
});
