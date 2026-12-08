import { prisma } from '../utils/prismaClient.js';
import { GEMINI_MODEL, GEMINI_TIMEOUTS, generateWithRetry, getGeminiModel } from '../config/gemini.js';
import { extractJsonFromModelText, jsonToStringArray } from '../utils/helper.js';
import { normalizeAiSummary } from '../utils/aiSummary.js';
import { HttpError } from '../utils/httpError.js';

export const REWRITE_MODES = ['shorter', 'simpler', 'hindi'] as const;
export type RewriteMode = (typeof REWRITE_MODES)[number];

const MAX_QUESTION_LENGTH = 1_000;

const REWRITE_INSTRUCTIONS: Record<RewriteMode, string> = {
  shorter:
    'Make it noticeably shorter (about half the words, 25 words at most) while asking the same thing at the same depth. Keep the reference to the applicant\'s specific project or choice.',
  simpler:
    'Rewrite it in plain, everyday English that is easy to read aloud to a 17-18 year old who may speak English as a second language. Short sentences, no jargon. Same meaning and same depth.',
  hindi:
    'Translate it into simple, conversational Hindi in Devanagari script, the way an interviewer would say it aloud. Keep technical terms and project names in English where Hindi speakers usually do. Same meaning and same depth.',
};

type Access = { workspaceId: number; questionId: string; assignedReviewerId?: number };

/** The question, if it belongs to an applicant in this workspace the caller can see. */
async function findQuestion({ workspaceId, questionId, assignedReviewerId }: Access) {
  const question = await prisma.interviewQuestion.findFirst({
    where: {
      id: questionId,
      candidate: {
        workspaceId,
        isDeleted: false,
        ...(assignedReviewerId === undefined ? {} : { assignedReviewerId }),
      },
    },
    select: {
      id: true,
      question: true,
      skillEvaluated: true,
      rationale: true,
      sourceText: true,
      candidate: {
        select: {
          name: true,
          aiSummary: true,
          activities: true,
          achievements: true,
          essays: { select: { title: true, content: true } },
        },
      },
    },
  });
  if (!question) throw new HttpError(404, 'Question not found');
  return question;
}

async function askGemini(workspaceId: number, prompt: string, feature: string): Promise<Record<string, unknown>> {
  const model = await getGeminiModel(workspaceId, GEMINI_MODEL, GEMINI_TIMEOUTS.questionGeneration);
  const result = await generateWithRetry(model, {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json' },
  }, feature);
  try {
    return JSON.parse(extractJsonFromModelText(result.response.text())) as Record<string, unknown>;
  } catch {
    throw new HttpError(502, 'The AI returned an unusable response. Please try again.');
  }
}

/** A rewritten version of the question; nothing is saved until the interviewer accepts it. */
export async function rewriteQuestion(access: Access, mode: RewriteMode) {
  const { question } = await findQuestion(access);
  const parsed = await askGemini(access.workspaceId, `You edit interview questions for undergraduate admissions interviews.

Rewrite the question below. ${REWRITE_INSTRUCTIONS[mode]}

Question:
"""
${question}
"""

Return JSON only: {"question": "<the rewritten question>"}`, `rewrite:${mode}`);
  const rewritten = typeof parsed.question === 'string' ? parsed.question.trim() : '';
  if (!rewritten) throw new HttpError(502, 'The AI returned an empty question. Please try again.');
  return { question: rewritten.slice(0, MAX_QUESTION_LENGTH) };
}

export async function updateQuestionText(access: Access, text: unknown) {
  if (typeof text !== 'string' || !text.trim()) throw new HttpError(400, 'Question cannot be empty.');
  if (text.trim().length > MAX_QUESTION_LENGTH) throw new HttpError(400, 'Question is too long.');
  await findQuestion(access);
  const saved = await prisma.interviewQuestion.update({
    where: { id: access.questionId },
    data: { question: text.trim() },
    select: { id: true, question: true },
  });
  return saved;
}

/** Drafts and saves what a strong answer covers, for questions generated before this existed. */
export async function generateExpectedAnswer(access: Access) {
  const item = await findQuestion(access);
  const summary = normalizeAiSummary(item.candidate?.aiSummary);
  const profile = {
    summary: summary?.summary ?? null,
    activities: jsonToStringArray(item.candidate?.activities).slice(0, 12),
    achievements: jsonToStringArray(item.candidate?.achievements).slice(0, 12),
    essays: (item.candidate?.essays ?? []).map((essay) => ({ title: essay.title, content: essay.content.slice(0, 2_000) })),
  };
  const parsed = await askGemini(access.workspaceId, `You help interviewers for undergraduate admissions at Plaksha University.

For the interview question below, describe what a strong answer from THIS applicant would cover, so the interviewer knows what to listen for.
- 3 to 5 short bullet points, each starting with "- ".
- Specific to the applicant's profile and the question; no model essay, no generic advice.
- Plain, simple English.
- Refer to the applicant as "the applicant" (or "they"); never assume their gender.

Question: ${item.question}
What it assesses: ${item.skillEvaluated}
Why it was asked: ${item.rationale}
Profile detail it comes from: ${item.sourceText ?? 'n/a'}

Applicant profile (JSON):
${JSON.stringify(profile)}

Return JSON only: {"expected_answer": "- point one\\n- point two\\n- point three"}`, 'expectedAnswer');
  const expectedAnswer = typeof parsed.expected_answer === 'string' ? parsed.expected_answer.trim() : '';
  if (!expectedAnswer) throw new HttpError(502, 'The AI returned an empty answer. Please try again.');
  await prisma.interviewQuestion.update({ where: { id: item.id }, data: { expectedAnswer } });
  return { expectedAnswer };
}
