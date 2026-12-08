import type { Request, Response } from 'express';
import { sendError } from '../utils/httpError.js';
import {
  getQuestionPromptSettings,
  resetQuestionPrompt,
  setQuestionPrompt,
} from '../service/questionPrompt.service.js';

// Guarded by requireAuth + requireWorkspaceAccess + admin role + URL workspace check.

export async function getQuestionPrompt(req: Request, res: Response): Promise<void> {
  try {
    res.status(200).json({ success: true, data: await getQuestionPromptSettings(req.membership!.workspaceId) });
  } catch (error) {
    sendError(res, error, 'questionPrompt/get', 'Failed to load the question prompt');
  }
}

export async function updateQuestionPrompt(req: Request, res: Response): Promise<void> {
  try {
    res.status(200).json({ success: true, data: await setQuestionPrompt(req.membership!.workspaceId, req.body?.prompt) });
  } catch (error) {
    sendError(res, error, 'questionPrompt/update', 'Failed to save the question prompt');
  }
}

export async function deleteQuestionPrompt(req: Request, res: Response): Promise<void> {
  try {
    res.status(200).json({ success: true, data: await resetQuestionPrompt(req.membership!.workspaceId) });
  } catch (error) {
    sendError(res, error, 'questionPrompt/reset', 'Failed to reset the question prompt');
  }
}
