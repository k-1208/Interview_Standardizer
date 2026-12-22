import type { AiProvider } from '../../generated/prisma/enums.js';

// The models a workspace can pick in Settings → API keys. All of them accept the
// requests this app sends (JSON schema output, low reasoning effort).
// Check the providers' deprecation pages when editing:
//   https://developers.openai.com/api/docs/deprecations
//   https://ai.google.dev/gemini-api/docs/deprecations

export type AiModelOption = { id: string; label: string; description: string };

const CATALOG: Record<AiProvider, AiModelOption[]> = {
  openai: [
    { id: 'gpt-6-luna', label: 'GPT-6 Luna', description: 'Fastest and cheapest' },
    { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', description: 'Fast, clear writing' },
    { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', description: 'Smarter, costs more' },
    { id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra', description: 'Most capable, most expensive' },
  ],
  gemini: [
    { id: 'gemini-3-flash-preview', label: 'Gemini 3 Flash (preview)', description: 'Fast' },
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', description: 'Fastest and cheapest' },
    { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', description: 'Balanced' },
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', description: 'Most capable Flash' },
  ],
};

/** Used when a workspace hasn't picked a model: GEMINI_MODEL / OPENAI_MODEL, else these. */
export const SERVER_DEFAULT_MODELS: Record<AiProvider, string> = {
  gemini: process.env.GEMINI_MODEL?.trim() || 'gemini-3-flash-preview',
  openai: process.env.OPENAI_MODEL?.trim() || 'gpt-6-luna',
};

/** The choices for a provider, including the server default when it isn't in the list. */
export const modelOptions = (provider: AiProvider): AiModelOption[] => {
  const options = CATALOG[provider];
  const fallback = SERVER_DEFAULT_MODELS[provider];
  return options.some(({ id }) => id === fallback)
    ? options
    : [{ id: fallback, label: fallback, description: 'Set on the server' }, ...options];
};

export const isModelOption = (provider: AiProvider, value: unknown): value is string =>
  typeof value === 'string' && modelOptions(provider).some(({ id }) => id === value);

/**
 * Per-model generationConfig overrides, spread last. Gemini 3 takes a thinking level (kept
 * low for speed), and 3.5+ deprecates temperature. OpenAI's settings are handled by its adapter.
 */
export const modelTuning = (model: string): Record<string, unknown> => ({
  ...(/^(?:models\/)?gemini-3(?:[.-]|$)/.test(model) ? { thinkingConfig: { thinkingLevel: 'low' } } : {}),
  ...(/^(?:models\/)?gemini-(?:3\.[5-9]|[4-9])/.test(model) ? { temperature: undefined } : {}),
});
