import { prisma } from '../utils/prismaClient.js';
import { HttpError } from '../utils/httpError.js';
import { DEFAULT_QUESTION_INSTRUCTIONS, QUESTION_PROMPT_MAX_LENGTH } from '../utils/prompt.js';

export type QuestionPromptSettings = {
  prompt: string;
  defaultPrompt: string;
  isCustom: boolean;
  updatedAt: string | null;
  maxLength: number;
};

/** The workspace's custom question instructions, or null to use the default. */
export async function getWorkspaceQuestionInstructions(workspaceId: number): Promise<string | null> {
  const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { questionPrompt: true } });
  return workspace?.questionPrompt?.trim() || null;
}

export async function getQuestionPromptSettings(workspaceId: number): Promise<QuestionPromptSettings> {
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { questionPrompt: true, questionPromptUpdatedAt: true },
  });
  if (!workspace) throw new HttpError(404, 'Workspace not found');
  const custom = workspace.questionPrompt?.trim() || null;
  return {
    prompt: custom ?? DEFAULT_QUESTION_INSTRUCTIONS,
    defaultPrompt: DEFAULT_QUESTION_INSTRUCTIONS,
    isCustom: custom !== null,
    updatedAt: custom ? workspace.questionPromptUpdatedAt?.toISOString() ?? null : null,
    maxLength: QUESTION_PROMPT_MAX_LENGTH,
  };
}

export async function setQuestionPrompt(workspaceId: number, value: unknown): Promise<QuestionPromptSettings> {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, 'Prompt cannot be empty.');
  const prompt = value.trim();
  if (prompt.length > QUESTION_PROMPT_MAX_LENGTH) {
    throw new HttpError(400, `Prompt is too long (max ${QUESTION_PROMPT_MAX_LENGTH.toLocaleString('en-IN')} characters).`);
  }
  // Saving the default text unchanged is the same as using the default.
  const custom = prompt === DEFAULT_QUESTION_INSTRUCTIONS.trim() ? null : prompt;
  await prisma.workspace.update({
    where: { id: workspaceId },
    data: { questionPrompt: custom, questionPromptUpdatedAt: custom ? new Date() : null },
  });
  return getQuestionPromptSettings(workspaceId);
}

export async function resetQuestionPrompt(workspaceId: number): Promise<QuestionPromptSettings> {
  await prisma.workspace.update({
    where: { id: workspaceId },
    data: { questionPrompt: null, questionPromptUpdatedAt: null },
  });
  return getQuestionPromptSettings(workspaceId);
}
