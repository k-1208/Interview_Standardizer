import { jsonToStringArray } from './helper.js';
import { readActivityEvaluation, type ActivityEvaluation } from './activityEvaluation.js';

export type CandidateAiSummary = {
  summary: string;
  keyInsights: string[];
  growthAreas: string[];
  activityRubric?: ActivityEvaluation;
};

/** aiSummary is stored as JSON text; older rows hold a plain summary string. */
export const serializeAiSummary = (value: CandidateAiSummary | undefined | null) =>
  value?.summary ? JSON.stringify(value) : null;

export const normalizeAiSummary = (stored: string | null | undefined): CandidateAiSummary | null => {
  if (!stored || !stored.trim()) return null;
  try {
    const parsed = JSON.parse(stored) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object' && typeof parsed.summary === 'string') {
      const activityRubric = readActivityEvaluation(parsed.activityRubric);
      return {
        summary: parsed.summary,
        keyInsights: jsonToStringArray(parsed.keyInsights),
        growthAreas: jsonToStringArray(parsed.growthAreas),
        ...(activityRubric ? { activityRubric } : {}),
      };
    }
  } catch {
    // legacy plain-text value
  }
  return { summary: stored.trim(), keyInsights: [], growthAreas: [] };
};
