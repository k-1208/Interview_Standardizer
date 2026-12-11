import { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware.js';
import { requireWorkspaceAccess, requireWorkspaceRole } from '../middleware/tenant.middleware.js';
import {
  getCandidateById,
  getCandidateTranscript,
  listCandidates,
  candidateEvaluation,
  candidateActivitySummaries,
  importNoPaperFormsCandidates,
  assignReviewer,
  deleteCandidate,
} from '../controllers/candidate.controller.js';
import { getOverview, updateCandidateStatus } from '../controllers/overview.controller.js';

const router = Router();

router.get('/', requireAuth, requireWorkspaceAccess, listCandidates);
router.get('/overview', requireAuth, requireWorkspaceAccess, getOverview);
router.get('/import/nopaperforms', requireAuth, requireWorkspaceAccess, requireWorkspaceRole(['super_admin', 'admin']), importNoPaperFormsCandidates);
router.post('/import/nopaperforms', requireAuth, requireWorkspaceAccess, requireWorkspaceRole(['super_admin', 'admin']), importNoPaperFormsCandidates);
router.get('/:id/transcript-analysis', requireAuth, requireWorkspaceAccess, getCandidateTranscript);
router.get('/:id', requireAuth, requireWorkspaceAccess, getCandidateById);
router.get('/:id/ai-summary', requireAuth, requireWorkspaceAccess, candidateEvaluation);
router.post('/:id/ai-summary', requireAuth, requireWorkspaceAccess, candidateEvaluation);
router.post('/:id/activity-summaries', requireAuth, requireWorkspaceAccess, candidateActivitySummaries);
router.patch('/:id/status', requireAuth, requireWorkspaceAccess, updateCandidateStatus);
router.post('/:id/assign', requireAuth, requireWorkspaceAccess, requireWorkspaceRole(['super_admin', 'admin']), assignReviewer);
router.delete('/:id', requireAuth, requireWorkspaceAccess, requireWorkspaceRole(['super_admin', 'admin']), deleteCandidate);

export default router;
