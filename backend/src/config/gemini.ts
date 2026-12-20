import {
  GoogleGenerativeAI,
  GoogleGenerativeAIAbortError,
  GoogleGenerativeAIFetchError,
  type GenerativeModel,
} from '@google/generative-ai';
import { HttpError } from '../utils/httpError.js';
import { resolveAiProvider, resolveApiKey, type AiProvider } from '../service/apiKey.service.js';
import { createOpenAIModel, OpenAIApiError, OpenAITimeoutError } from './openai.js';

// The AI layer. Each workspace picks its provider (Gemini or OpenAI) in Settings →
// API keys; the server default is AI_PROVIDER. Keys come from the workspace's own
// settings, falling back to GEMINI_API_KEY / OPENAI_API_KEY in the environment.

export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3-flash-preview';
export const GEMINI_EVALUATION_MODEL = process.env.GEMINI_EVALUATION_MODEL || 'gemini-2.0-flash';
export const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-5-mini';
export const OPENAI_EVALUATION_MODEL = process.env.OPENAI_EVALUATION_MODEL || OPENAI_MODEL;

/** 'default' does the main work; 'evaluation' is the cheaper model that grades AI output. */
export type ModelTier = 'default' | 'evaluation';

const MODELS: Record<AiProvider, Record<ModelTier, string>> = {
  gemini: { default: GEMINI_MODEL, evaluation: GEMINI_EVALUATION_MODEL },
  openai: { default: OPENAI_MODEL, evaluation: OPENAI_EVALUATION_MODEL },
};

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

// Per-call time limits so a hung AI request can't block a worker slot or an HTTP request.
const timeoutFromEnv = (name: string, fallbackMs: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallbackMs;
};

export const GEMINI_TIMEOUTS = {
  questionGeneration: timeoutFromEnv('GEMINI_QUESTIONS_TIMEOUT_MS', 60_000),
  evaluation: timeoutFromEnv('GEMINI_EVALUATION_TIMEOUT_MS', 60_000),
  transcriptAnalysis: timeoutFromEnv('GEMINI_TRANSCRIPT_TIMEOUT_MS', 90_000),
} as const;
export const AI_TIMEOUTS = GEMINI_TIMEOUTS;

type GenerateRequest = Parameters<GenerativeModel['generateContent']>[0];
type GenerateOptions = Parameters<GenerativeModel['generateContent']>[1];
type GenerateResult = Awaited<ReturnType<GenerativeModel['generateContent']>>;

/** What the app needs from a model, whichever provider serves it. */
export type AiModel = {
  model: string;
  generateContent(request: GenerateRequest, options?: GenerateOptions): Promise<GenerateResult>;
};

/** A model from the workspace's chosen AI provider, bound to its API key (or the server default). */
export const getAiModel = async (workspaceId: number, tier: ModelTier = 'default', timeoutMs?: number): Promise<AiModel> => {
  const provider = await resolveAiProvider(workspaceId);
  const model = MODELS[provider][tier];
  const apiKey = await resolveApiKey(workspaceId, provider);
  if (provider === 'openai') {
    // The adapter returns the subset of Gemini's response shape the app reads.
    return createOpenAIModel({ apiKey, model, timeoutMs }) as unknown as AiModel;
  }
  return clientFor(apiKey).getGenerativeModel({ model }, timeoutMs === undefined ? undefined : { timeout: timeoutMs });
};

export const isAiTimeout = (error: unknown) =>
  error instanceof GoogleGenerativeAIAbortError || error instanceof OpenAITimeoutError;
/** @deprecated use isAiTimeout */
export const isGeminiTimeout = isAiTimeout;

// ─── Calling the provider robustly ───────────────────────────────────────────

const RETRY_DELAYS_MS = [2_000, 6_000];
const MAX_RETRY_AFTER_MS = 20_000;

const fetchError = (error: unknown) => (error instanceof GoogleGenerativeAIFetchError ? error : null);
const openAIError = (error: unknown) => (error instanceof OpenAIApiError ? error : null);

/** True when the daily (not per-minute) quota is used up: waiting a few seconds won't help. */
const isDailyQuota = (error: GoogleGenerativeAIFetchError) =>
  JSON.stringify(error.errorDetails ?? []).includes('PerDay');

/** OpenAI: the account is out of credits / over its billing limit. */
const isOpenAIQuotaExhausted = (error: OpenAIApiError) => error.code === 'insufficient_quota';

/** True when the provider's quota or credits are used up, so retrying soon won't help. */
export const isQuotaExhausted = (error: unknown) => {
  const fetchErr = fetchError(error);
  if (fetchErr) return fetchErr.status === 429 && isDailyQuota(fetchErr);
  const oaiErr = openAIError(error);
  return Boolean(oaiErr && isOpenAIQuotaExhausted(oaiErr));
};

/** Retry delay the provider asked for, if any. */
const retryAfterMs = (error: unknown) => {
  const fetchErr = fetchError(error);
  if (fetchErr) {
    const match = /"retryDelay":"(\d+(?:\.\d+)?)s"/.exec(JSON.stringify(fetchErr.errorDetails ?? []));
    return match ? Number(match[1]) * 1_000 : null;
  }
  return openAIError(error)?.retryAfterMs ?? null;
};

const isTransientStatus = (status: number | undefined) =>
  status === 500 || status === 502 || status === 503 || status === 504;

const isTransient = (error: unknown) => {
  const fetchErr = fetchError(error);
  if (fetchErr) {
    if (fetchErr.status === 429) return !isDailyQuota(fetchErr);
    return isTransientStatus(fetchErr.status);
  }
  const oaiErr = openAIError(error);
  if (oaiErr) {
    if (oaiErr.status === 429) return !isOpenAIQuotaExhausted(oaiErr);
    return isTransientStatus(oaiErr.status);
  }
  return false;
};

const providerOf = (model: AiModel) => ('provider' in model && model.provider === 'openai' ? 'openai' : 'gemini');

/**
 * generateContent with short retries for brief outages and per-minute rate limits,
 * plus a usage log line per call (feature, tokens) for cost tracking.
 */
export async function generateWithRetry(
  model: AiModel,
  request: GenerateRequest,
  feature: string,
  options?: GenerateOptions,
): Promise<GenerateResult> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const started = Date.now();
      const result = await model.generateContent(request, options);
      const usage = result.response.usageMetadata;
      console.log(JSON.stringify({
        event: 'ai_usage',
        provider: providerOf(model),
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
      const wait = retryAfterMs(error);
      const delay = Math.max(RETRY_DELAYS_MS[attempt] ?? 0, wait ?? 0);
      if (attempt >= RETRY_DELAYS_MS.length || !isTransient(error) || delay > MAX_RETRY_AFTER_MS) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

const TIMEOUT_MESSAGE = 'The AI took too long to respond. Please try again.';
const RATE_LIMIT_MESSAGE = 'The AI is receiving too many requests right now. Please wait a minute and try again.';
const UNAVAILABLE_MESSAGE = 'The AI service is temporarily unavailable. Please try again in a minute.';
const DECLINED_MESSAGE = 'The AI declined to answer this request. Try rephrasing or regenerating.';

const openAIHttpError = (error: OpenAIApiError): HttpError | null => {
  if (error.status === 429) {
    return isOpenAIQuotaExhausted(error)
      ? new HttpError(429, 'The OpenAI API key has no credits or quota left. Ask an admin to check billing for the key, or switch the AI provider (Settings → API keys).')
      : new HttpError(429, RATE_LIMIT_MESSAGE);
  }
  if (error.status === 401) {
    return new HttpError(502, 'The OpenAI API key is invalid. Ask an admin to check Settings → API keys.');
  }
  if (error.status === 403) {
    return new HttpError(502, 'The OpenAI API key was rejected for this model. Ask an admin to check Settings → API keys.');
  }
  if (error.status === 404 && error.code === 'model_not_found') {
    return new HttpError(502, 'The configured OpenAI model is not available to this API key. Ask an admin to check the key or the OPENAI_MODEL setting.');
  }
  if (error.code === 'refusal' || error.code === 'content_filter') return new HttpError(422, DECLINED_MESSAGE);
  if (error.status >= 500) return new HttpError(503, UNAVAILABLE_MESSAGE);
  return null;
};

/** A user-facing HttpError for an AI provider failure, or null if it isn't one. */
export function aiHttpError(error: unknown): HttpError | null {
  if (isAiTimeout(error)) return new HttpError(504, TIMEOUT_MESSAGE);
  const oaiErr = openAIError(error);
  if (oaiErr) return openAIHttpError(oaiErr);
  const fetchErr = fetchError(error);
  if (!fetchErr) return null;
  if (fetchErr.status === 429) {
    return isDailyQuota(fetchErr)
      ? new HttpError(429, 'The daily AI quota for this Gemini API key is used up. Try again tomorrow, or ask an admin to enable billing for the key (Settings → API keys).')
      : new HttpError(429, RATE_LIMIT_MESSAGE);
  }
  if (fetchErr.status === 400 && /api key/i.test(fetchErr.message)) {
    return new HttpError(502, 'The Gemini API key is invalid. Ask an admin to check Settings → API keys.');
  }
  if (fetchErr.status === 401 || fetchErr.status === 403) {
    return new HttpError(502, 'The Gemini API key was rejected. Ask an admin to check Settings → API keys.');
  }
  if (fetchErr.status === 400 && /safety|blocked/i.test(fetchErr.message)) {
    return new HttpError(422, DECLINED_MESSAGE);
  }
  if (typeof fetchErr.status === 'number' && fetchErr.status >= 500) {
    return new HttpError(503, UNAVAILABLE_MESSAGE);
  }
  return null;
}
/** @deprecated use aiHttpError */
export const geminiHttpError = aiHttpError;
