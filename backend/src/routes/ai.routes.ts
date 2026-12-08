import { Router } from 'express';
import {
  createExpectedAnswer,
  generateQuestions,
  rewriteInterviewQuestion,
  sendInterviewBot,
  updateInterviewQuestion,
} from '../controllers/ai.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { requireWorkspaceAccess } from '../middleware/tenant.middleware.js';

const router = Router();

// POST /api/ai/questions/generate
// Both require workspace membership; candidates are looked up inside that workspace only.
router.post('/questions/generate', requireAuth, requireWorkspaceAccess, generateQuestions);
// Single saved question: rewrite preview, save edited text, expected answer.
router.post('/questions/:questionId/rewrite', requireAuth, requireWorkspaceAccess, rewriteInterviewQuestion);
router.patch('/questions/:questionId', requireAuth, requireWorkspaceAccess, updateInterviewQuestion);
router.post('/questions/:questionId/expected-answer', requireAuth, requireWorkspaceAccess, createExpectedAnswer);
// POST /api/ai/bot/join
router.post('/bot/join', requireAuth, requireWorkspaceAccess, sendInterviewBot);

export default router;
