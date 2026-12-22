/**
 * OpenAI adapter with the same surface the app uses from Gemini's GenerativeModel:
 * `generateContent(request, { signal })` returning `{ response: { text(), usageMetadata, candidates } }`.
 * Gemini-shaped requests (systemInstruction, contents, generationConfig with a
 * responseSchema) are translated to the Chat Completions API, so call sites don't
 * need to know which provider a workspace picked. Uses fetch: no extra dependency.
 */

export const OPENAI_BASE_URL = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');

/** An HTTP error from the OpenAI API (status, plus OpenAI's error code such as insufficient_quota). */
export class OpenAIApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly retryAfterMs: number | null;

  constructor(message: string, status: number, code: string | null, retryAfterMs: number | null) {
    super(message);
    this.name = 'OpenAIApiError';
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

/** The request was aborted: by its time limit or by the caller's signal. */
export class OpenAITimeoutError extends Error {
  constructor(message = 'OpenAI request timed out') {
    super(message);
    this.name = 'OpenAITimeoutError';
  }
}

type Part = { text?: string } | string;
type Content = { role?: string; parts?: Part[] };
type GeminiSchema = Record<string, unknown>;
type GenerationConfig = {
  temperature?: number;
  maxOutputTokens?: number;
  responseMimeType?: string;
  responseSchema?: GeminiSchema;
  thinkingConfig?: { thinkingLevel?: string };
};
type GeminiLikeRequest =
  | string
  | Part[]
  | { contents?: Content[]; systemInstruction?: string | Content | Part; generationConfig?: GenerationConfig };

type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

const partText = (part: Part | undefined) => (typeof part === 'string' ? part : part?.text ?? '');
const contentText = (content: string | Content | Part | undefined): string => {
  if (!content) return '';
  if (typeof content === 'string') return content;
  if ('parts' in content && Array.isArray(content.parts)) return content.parts.map(partText).join('');
  return partText(content as Part);
};

/** Gemini's OpenAPI-subset schema -> JSON Schema (drops Gemini-only keys such as format: 'enum'). */
export const toJsonSchema = (schema: GeminiSchema): GeminiSchema => {
  const out: GeminiSchema = {};
  const type = typeof schema.type === 'string' ? schema.type.toLowerCase() : undefined;
  if (type) out.type = schema.nullable ? [type, 'null'] : type;
  for (const key of ['description', 'enum', 'required', 'minItems', 'maxItems'] as const) {
    if (schema[key] !== undefined) out[key] = schema[key];
  }
  if (schema.items && typeof schema.items === 'object') out.items = toJsonSchema(schema.items as GeminiSchema);
  if (schema.properties && typeof schema.properties === 'object') {
    out.properties = Object.fromEntries(
      Object.entries(schema.properties as Record<string, GeminiSchema>).map(([name, value]) => [name, toJsonSchema(value)]),
    );
  }
  return out;
};

/** gpt-5 and later, o1/o3/o4…: reasoning models take reasoning_effort and reject a custom temperature. */
export const isReasoningModel = (model: string) => /^(o\d|gpt-([5-9]|\d{2}))/i.test(model);

const REASONING_EFFORTS = new Set(['low', 'medium', 'high']); // accepted by every current model; newer ones reject 'minimal'
const configuredEffort = process.env.OPENAI_REASONING_EFFORT?.trim().toLowerCase() ?? '';
const DEFAULT_REASONING_EFFORT = REASONING_EFFORTS.has(configuredEffort) ? configuredEffort : 'low';

/** Builds the Chat Completions request body for a Gemini-shaped request. */
export const buildChatRequest = (model: string, request: GeminiLikeRequest) => {
  const messages: ChatMessage[] = [];
  let config: GenerationConfig = {};

  if (typeof request === 'string' || Array.isArray(request)) {
    messages.push({ role: 'user', content: typeof request === 'string' ? request : request.map(partText).join('') });
  } else {
    config = request.generationConfig ?? {};
    const system = contentText(request.systemInstruction);
    if (system) messages.push({ role: 'system', content: system });
    for (const content of request.contents ?? []) {
      messages.push({ role: content.role === 'model' ? 'assistant' : 'user', content: contentText(content) });
    }
  }

  const body: Record<string, unknown> = { model, messages };
  const wantsJson = config.responseMimeType === 'application/json';
  if (wantsJson && config.responseSchema) {
    body.response_format = {
      type: 'json_schema',
      json_schema: { name: 'response', schema: toJsonSchema(config.responseSchema), strict: false },
    };
  } else if (wantsJson) {
    body.response_format = { type: 'json_object' };
  }
  // JSON mode requires the word "JSON" somewhere in the messages.
  if (wantsJson && !messages.some((message) => /json/i.test(message.content))) {
    messages.unshift({ role: 'system', content: 'Respond with a single JSON object.' });
  }

  if (config.maxOutputTokens) body.max_completion_tokens = config.maxOutputTokens;
  if (isReasoningModel(model)) {
    const level = config.thinkingConfig?.thinkingLevel?.toLowerCase();
    body.reasoning_effort = level && REASONING_EFFORTS.has(level) ? level : DEFAULT_REASONING_EFFORT;
  } else if (typeof config.temperature === 'number') {
    body.temperature = config.temperature;
  }
  return body;
};

const FINISH_REASONS: Record<string, string> = {
  stop: 'STOP',
  length: 'MAX_TOKENS',
  content_filter: 'SAFETY',
  tool_calls: 'STOP',
};

const retryAfterMs = (headers: Headers) => {
  const ms = Number(headers.get('retry-after-ms'));
  if (Number.isFinite(ms) && ms > 0) return ms;
  const seconds = Number(headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1_000 : null;
};

type ChatCompletion = {
  choices?: Array<{ message?: { content?: string | null; refusal?: string | null }; finish_reason?: string }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    completion_tokens_details?: { reasoning_tokens?: number };
  };
};

export type OpenAIModel = ReturnType<typeof createOpenAIModel>;

export const createOpenAIModel = ({ apiKey, model, timeoutMs }: { apiKey: string; model: string; timeoutMs?: number | undefined }) => ({
  model,
  provider: 'openai' as const,
  async generateContent(request: GeminiLikeRequest, options?: { signal?: AbortSignal | undefined; timeout?: number | undefined }) {
    const limit = options?.timeout ?? timeoutMs;
    const signals = [options?.signal, limit ? AbortSignal.timeout(limit) : undefined].filter(
      (signal): signal is AbortSignal => Boolean(signal),
    );

    let response: Response;
    let bodyText: string;
    try {
      response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(buildChatRequest(model, request)),
        signal: signals.length ? AbortSignal.any(signals) : null,
      });
      // Read the body here too: the time limit or a dropped connection can hit after the headers arrive.
      bodyText = await response.text();
    } catch (error) {
      if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
        throw new OpenAITimeoutError();
      }
      // Network failure: treat like an outage so it's retried and reported as one.
      throw new OpenAIApiError(error instanceof Error ? error.message : 'OpenAI request failed', 503, 'network_error', null);
    }

    let raw: ChatCompletion & { error?: { message?: string; code?: string | null; type?: string } } = {};
    try {
      raw = JSON.parse(bodyText) ?? {};
    } catch {
      // An error page from a proxy keeps its HTTP status below; a 200 that isn't JSON is a bad gateway.
      if (response.ok) throw new OpenAIApiError('OpenAI returned a response that is not JSON', 502, 'invalid_response', null);
    }
    if (!response.ok) {
      throw new OpenAIApiError(
        raw.error?.message || `OpenAI request failed with status ${response.status}`,
        response.status,
        raw.error?.code ?? raw.error?.type ?? null,
        retryAfterMs(response.headers),
      );
    }

    const choice = raw.choices?.[0];
    if (choice?.message?.refusal) {
      throw new OpenAIApiError(`OpenAI refused: ${choice.message.refusal}`, 400, 'refusal', null);
    }
    const text = choice?.message?.content ?? '';
    const usage = raw.usage;
    return {
      response: {
        text: () => text,
        candidates: [{ finishReason: FINISH_REASONS[choice?.finish_reason ?? ''] ?? 'OTHER' }],
        usageMetadata: {
          promptTokenCount: usage?.prompt_tokens,
          candidatesTokenCount: usage?.completion_tokens,
          totalTokenCount: usage?.total_tokens,
          thoughtsTokenCount: usage?.completion_tokens_details?.reasoning_tokens,
        },
      },
    };
  },
});
