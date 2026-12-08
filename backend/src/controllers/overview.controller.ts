import type { Request, Response } from 'express';
import { badRequest, forbidden, isDbId, sendError } from '../utils/httpError.js';
import { CANDIDATE_STATUSES, getWorkspaceOverview, setCandidateStatus } from '../service/overview.service.js';

export async function getOverview(req: Request, res: Response): Promise<void> {
  try {
    if (!req.membership) throw forbidden('Workspace access is required.');
    res.status(200).json({ success: true, data: await getWorkspaceOverview(req.membership) });
  } catch (error) {
    sendError(res, error, 'candidate/getOverview', 'Failed to load the overview');
  }
}

export async function updateCandidateStatus(req: Request, res: Response): Promise<void> {
  try {
    if (!req.membership) throw forbidden('Workspace access is required.');
    const candidateId = Number(req.params.id);
    if (!isDbId(candidateId)) throw badRequest('Valid applicant id is required');
    const status = req.body?.status;
    if (!CANDIDATE_STATUSES.includes(status)) {
      throw badRequest(`status must be one of: ${CANDIDATE_STATUSES.join(', ')}`);
    }
    res.status(200).json({ success: true, data: await setCandidateStatus(req.membership, candidateId, status) });
  } catch (error) {
    sendError(res, error, 'candidate/updateStatus', 'Failed to update the review status');
  }
}
