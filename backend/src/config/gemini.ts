import {
  GoogleGenerativeAI,
  GoogleGenerativeAIAbortError,
  GoogleGenerativeAIFetchError,
  type GenerativeModel,
} from '@google/generative-ai';
import { HttpError } from '../utils/httpError.js';
import { resolveApiKey } from '../service/apiKey.service.js';

// GEMINI_API_KEY is now optional: it is the server-wide default, used when a
// workspace hasn't set its own key in Settings → API keys.

export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3-flash-preview';
export const GEMINI_EVALUATION_MODEL = process.env.GEMINI_EVALUATION_MODEL || 'gemini-2.0-flash';

// One client per distinct key (workspaces can bring their own).
const clients = new Map<string, GoogleGenerativeAI>();
const clientFor = (apiKey: string) => {
  let client = clients.get(apiKey);
  if (!client) {
    client = new GoogleGenerativeAI(apiKey);
    clients.set(apiKey, client);
  }
  return client;
};

// Per-call time limits so a hung Gemini request can't block a worker slot or an HTTP request.
const timeoutFromEnv = (name: string, fallbackMs: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallbackMs;
};

export const GEMINI_TIMEOUTS = {
  questionGeneration: timeoutFromEnv('GEMINI_QUESTIONS_TIMEOUT_MS', 60_000),
  evaluation: timeoutFromEnv('GEMINI_EVALUATION_TIMEOUT_MS', 60_000),
  transcriptAnalysis: timeoutFromEnv('GEMINI_TRANSCRIPT_TIMEOUT_MS', 90_000),
} as const;

/** Gemini model bound to the workspace's API key (or the server default). */
export const getGeminiModel = async (workspaceId: number, model: string, timeoutMs?: number) => {
  const apiKey = await resolveApiKey(workspaceId, 'gemini');
  return clientFor(apiKey).getGenerativeModel({ model }, timeoutMs === undefined ? undefined : { timeout: timeoutMs });
};

export const isGeminiTimeout = (error: unknown) => error instanceof GoogleGenerativeAIAbortError;

// ─── Calling Gemini robustly ────────────────────────────────────────────────

type GenerateRequest = Parameters<GenerativeModel['generateContent']>[0];
type GenerateResult = Awaited<ReturnType<GenerativeModel['generateContent']>>;

const RETRY_DELAYS_MS = [2_000, 6_000];
const MAX_RETRY_AFTER_MS = 20_000;

const fetchError = (error: unknown) => (error instanceof GoogleGenerativeAIFetchError ? error : null);

/** True when the daily (not per-minute) quota is used up: waiting a few seconds won't help. */
const isDailyQuota = (error: GoogleGenerativeAIFetchError) =>
  JSON.stringify(error.errorDetails ?? []).includes('PerDay');

/** Retry delay Gemini asked for (RetryInfo "35s"), if any. */
const retryAfterMs = (error: GoogleGenerativeAIFetchError) => {
  const match = /"retryDelay":"(\d+(?:\.\d+)?)s"/.exec(JSON.stringify(error.errorDetails ?? []));
  return match ? Number(match[1]) * 1_000 : null;
};

const isTransient = (error: unknown) => {
  const fetchErr = fetchError(error);
  if (!fetchErr) return false;
  if (fetchErr.status === 429) return !isDailyQuota(fetchErr);
  return fetchErr.status === 500 || fetchErr.status === 502 || fetchErr.status === 503 || fetchErr.status === 504;
};

/**
 * generateContent with short retries for brief outages and per-minute rate limits,
 * plus a usage log line per call (feature, tokens) for cost tracking.
 */
export async function generateWithRetry(
  model: GenerativeModel,
  request: GenerateRequest,
  feature: string,
  options?: Parameters<GenerativeModel['generateContent']>[1],
): Promise<GenerateResult> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const started = Date.now();
      const result = await model.generateContent(request, options);
      const usage = result.response.usageMetadata;
      console.log(JSON.stringify({
        event: 'gemini_usage',
        feature,
        model: model.model.replace(/^models\//, ''),
        inputTokens: usage?.promptTokenCount ?? null,
        outputTokens: usage?.candidatesTokenCount ?? null,
        thinkingTokens: (usage as { thoughtsTokenCount?: number } | undefined)?.thoughtsTokenCount ?? null,
        ms: Date.now() - started,
        attempt: attempt + 1,
      }));
      return result;
    } catch (error) {
      const fetchErr = fetchError(error);
      const wait = fetchErr ? retryAfterMs(fetchErr) : null;
      const delay = Math.max(RETRY_DELAYS_MS[attempt] ?? 0, wait ?? 0);
      if (attempt >= RETRY_DELAYS_MS.length || !isTransient(error) || delay > MAX_RETRY_AFTER_MS) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

/** A user-facing HttpError for a Gemini failure, or null if it isn't one. */
export function geminiHttpError(error: unknown): HttpError | null {
  if (isGeminiTimeout(error)) return new HttpError(504, 'The AI took too long to respond. Please try again.');
  const fetchErr = fetchError(error);
  if (!fetchErr) return null;
  if (fetchErr.status === 429) {
    return isDailyQuota(fetchErr)
      ? new HttpError(429, 'The daily AI quota for this Gemini API key is used up. Try again tomorrow, or ask an admin to enable billing for the key (Settings → API keys).')
      : new HttpError(429, 'The AI is receiving too many requests right now. Please wait a minute and try again.');
  }
  if (fetchErr.status === 400 && /api key/i.test(fetchErr.message)) {
    return new HttpError(502, 'The Gemini API key is invalid. Ask an admin to check Settings → API keys.');
  }
  if (fetchErr.status === 401 || fetchErr.status === 403) {
    return new HttpError(502, 'The Gemini API key was rejected. Ask an admin to check Settings → API keys.');
  }
  if (fetchErr.status === 400 && /safety|blocked/i.test(fetchErr.message)) {
    return new HttpError(422, 'The AI declined to answer this request. Try rephrasing or regenerating.');
  }
  if (typeof fetchErr.status === 'number' && fetchErr.status >= 500) {
    return new HttpError(503, 'The AI service is temporarily unavailable. Please try again in a minute.');
  }
  return null;
}
