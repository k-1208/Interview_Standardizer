const BACKEND_BASE_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data?: T;
}

export interface GenerateQuestionsInput {
  workspaceId: number;
  candidateId?: number;
  role?: string;
  context?: string;
  count?: number;
  interviewDurationMinutes?: number;
  difficulty?: "easy" | "medium" | "hard";
  /** Replace the saved questions with a freshly generated set. */
  regenerate?: boolean;
}

export interface GeneratedQuestionPayload {
  questions: Array<{
    question: string;
    dimension: "Curiosity" | "Depth of Thinking" | "Learning Ability" | "Decision-Making" | "Intellectual Honesty";
    anchor: string;
    cognitive_type: "trade-off" | "reflection" | "counterfactual" | "abstraction" | "failure analysis";
    difficulty: "easy" | "medium" | "hard";
    why_this_question: string;
    /** What a strong answer covers ("- " bullets); null for older questions. */
    expected_answer: string | null;
    /** Saved question id. */
    id?: string;
  }>;
}

export interface GenerateQuestionsResponse {
  candidateId: number | null;
  candidateName: string;
  role: string;
  interviewDurationMinutes: number;
  difficulty: "easy" | "medium" | "hard";
  questionCount: number;
  questions: GeneratedQuestionPayload["questions"];
  generatedAt: string;
}

export const generateInterviewQuestions = async (input: GenerateQuestionsInput) => {
  const response = await fetch(`${BACKEND_BASE_URL}/api/ai/questions/generate`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      "ngrok-skip-browser-warning": "true",
      "X-Requested-With": "XMLHttpRequest",
    },
    body: JSON.stringify(input),
  });

  const raw = (await response.json().catch(() => ({}))) as ApiResponse<GenerateQuestionsResponse>;

  if (!response.ok || !raw.success || !raw.data) {
    throw new Error(raw.message || "Failed to generate interview questions");
  }

  return raw.data;
};

export interface SendBotInput {
  workspaceId: number;
  meetingUrl: string;
  candidateId?: number;
  botName?: string;
  joinAt?: string | null;
}

export interface SendBotResponse {
  id: string;
  meeting_url: unknown;
  bot_name?: string;
  join_at?: string | null;
  recording_config?: unknown;
}

export const sendInterviewBot = async (input: SendBotInput) => {
  const response = await fetch(`${BACKEND_BASE_URL}/api/ai/bot/join`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      "ngrok-skip-browser-warning": "true",
      "X-Requested-With": "XMLHttpRequest",
    },
    body: JSON.stringify(input),
  });

  const raw = (await response.json().catch(() => ({}))) as ApiResponse<SendBotResponse>;

  if (!response.ok || !raw.success || !raw.data) {
    throw new Error(raw.message || "Failed to send bot to meeting");
  }

  return raw.data;
};

/** A generated question as shown on the questions page. */
export interface InterviewQuestion {
  id: string;
  category: string;
  difficulty: "easy" | "medium" | "hard";
  question: string;
  dimension: string;
  thinkingType: string;
  rationale: string;
  sourceText: string;
  expectedAnswer: string | null;
}

export type RewriteMode = "shorter" | "simpler" | "hindi";

const postJson = async <T>(path: string, method: "POST" | "PATCH", body: Record<string, unknown>): Promise<T> => {
  const response = await fetch(`${BACKEND_BASE_URL}${path}`, {
    method,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      "ngrok-skip-browser-warning": "true",
      "X-Requested-With": "XMLHttpRequest",
    },
    body: JSON.stringify(body),
  });
  const raw = (await response.json().catch(() => ({}))) as ApiResponse<T>;
  if (!response.ok || !raw.success || !raw.data) throw new Error(raw.message || "Request failed");
  return raw.data;
};

/** A rewritten version of a saved question (not saved until accepted). */
export const rewriteQuestion = (workspaceId: number, questionId: string, mode: RewriteMode) =>
  postJson<{ question: string }>(`/api/ai/questions/${encodeURIComponent(questionId)}/rewrite`, "POST", { workspaceId, mode });

export const saveQuestionText = (workspaceId: number, questionId: string, question: string) =>
  postJson<{ id: string; question: string }>(`/api/ai/questions/${encodeURIComponent(questionId)}`, "PATCH", { workspaceId, question });

export const createExpectedAnswer = (workspaceId: number, questionId: string) =>
  postJson<{ expectedAnswer: string }>(`/api/ai/questions/${encodeURIComponent(questionId)}/expected-answer`, "POST", { workspaceId });
