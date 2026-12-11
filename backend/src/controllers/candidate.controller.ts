import { badRequest, forbidden, sendError, isDbId } from '../utils/httpError.js';
import { getNoPaperFormsImportStatus, startNoPaperFormsImport } from '../service/nopaperformsImport.service.js';
import { getCandidateEvaluation } from '../service/candidateEvaluation.service.js';
import { getActivitySummaries } from '../service/activitySummaries.service.js';
import type { Request, Response } from 'express';
import {
	getCandidateDetail,
	getCandidates,
	getCandidateTranscriptAnalysis,
	assignCandidateReviewer,
	softDeleteCandidate,
} from '../service/candidate.service.js';

export async function getCandidateById(req: Request, res: Response): Promise<void> {
	if (!req.user?.userId) {
		res.status(401).json({ success: false, message: 'Unauthorized' });
		return;
	}

	const candidateId = Number(req.params.id);
	const workspaceId = Number(req.query.workspaceId);

	if (!isDbId(candidateId)) {
		res.status(400).json({ success: false, message: 'Valid applicant id is required' });
		return;
	}

	if (!isDbId(workspaceId)) {
		res.status(400).json({ success: false, message: 'Valid workspaceId is required' });
		return;
	}

	try {
		const data = await getCandidateDetail({
			userId: req.user.userId,
			workspaceId,
			candidateId,
		});

		res.status(200).json({ success: true, data });
	} catch (error) {
		sendError(res, error, 'candidate/getCandidateById', 'Failed to load applicant');
	}
}

export async function listCandidates(req: Request, res: Response): Promise<void> {
	if (!req.user?.userId) {
		res.status(401).json({ success: false, message: 'Unauthorized' });
		return;
	}

	const workspaceId = Number(req.query.workspaceId);

	if (!isDbId(workspaceId)) {
		res.status(400).json({ success: false, message: 'Valid workspaceId is required' });
		return;
	}

	try {
		const data = await getCandidates({
			userId: req.user.userId,
			workspaceId,
		});

		res.status(200).json({ success: true, data });
	} catch (error) {
		sendError(res, error, 'candidate/listCandidates', 'Failed to load applicants');
	}
}

export async function candidateEvaluation(req: Request, res: Response): Promise<void> {
	try {
		const candidateId = Number(req.params.id);
		if (!Number.isSafeInteger(candidateId) || candidateId <= 0) {
			throw badRequest('Valid candidate id is required.');
		}
		if (!req.membership) throw forbidden('Workspace access is required.');
		const enqueue = req.method === 'POST';
		const data = await getCandidateEvaluation(candidateId, req.membership, enqueue);
		res.set('Cache-Control', 'no-store').status(enqueue && data.state === 'pending' ? 202 : 200).json({ success: true, data });
	} catch (error) {
		sendError(res, error, 'candidate/aiSummary', 'Failed to load the AI summary.');
	}
}

export async function candidateActivitySummaries(req: Request, res: Response): Promise<void> {
	try {
		const candidateId = Number(req.params.id);
		if (!isDbId(candidateId)) throw badRequest('Valid candidate id is required.');
		if (!req.membership) throw forbidden('Workspace access is required.');
		const regenerate: unknown = req.body?.regenerate;
		if (regenerate !== undefined && typeof regenerate !== 'boolean') {
			throw badRequest('Regenerate must be a boolean.');
		}
		const data = await getActivitySummaries(candidateId, req.membership, regenerate === true);
		res.set('Cache-Control', 'no-store').json({ success: true, data });
	} catch (error) {
		sendError(res, error, 'candidate/activitySummaries', 'Failed to load the AI activity summaries.');
	}
}

export async function importNoPaperFormsCandidates(req: Request, res: Response): Promise<void> {
	try {
		if (!req.membership) throw forbidden('Workspace access is required.');
		const workspaceId = req.membership.workspaceId;
		if (req.method === 'GET') {
			const data = await getNoPaperFormsImportStatus(workspaceId);
			res.set('Cache-Control', 'no-store').json({ success: true, data });
			return;
		}
		const filter: unknown = req.body?.applicationStatus ?? 'all';
		if (filter !== 'all' && filter !== 'completed' && filter !== 'pending') {
			throw badRequest('Application status must be all, completed, or pending.');
		}
		const data = await startNoPaperFormsImport(workspaceId, filter);
		res.status(202).json({ success: true, data });
	} catch (error) {
		sendError(res, error, 'candidate/importNoPaperForms', 'Failed to import applications.');
	}
}

export async function getCandidateTranscript(req: Request, res: Response): Promise<void> {
	if (!req.user?.userId) {
		res.status(401).json({ success: false, message: 'Unauthorized' });
		return;
	}

	const candidateId = Number(req.params.id);
	const workspaceId = Number(req.query.workspaceId);

	if (!isDbId(candidateId)) {
		res.status(400).json({ success: false, message: 'Valid applicant id is required' });
		return;
	}

	if (!isDbId(workspaceId)) {
		res.status(400).json({ success: false, message: 'Valid workspaceId is required' });
		return;
	}

	try {
		const data = await getCandidateTranscriptAnalysis({
			userId: req.user.userId,
			workspaceId,
			candidateId,
		});

		res.status(200).json({ success: true, data });
	} catch (error) {
		sendError(res, error, 'candidate/getCandidateTranscript', 'Failed to load transcript analysis');
	}
}

export async function assignReviewer(req: Request, res: Response): Promise<void> {
	if (!req.user?.userId) {
		res.status(401).json({ success: false, message: 'Unauthorized' });
		return;
	}

	const candidateId = Number(req.params.id);
	const { workspaceId, reviewerId } = req.body || {};

	if (!isDbId(candidateId)) {
		res.status(400).json({ success: false, message: 'Valid applicant id is required' });
		return;
	}

	if (!workspaceId || !reviewerId) {
		res.status(400).json({ success: false, message: 'workspaceId and reviewerId are required' });
		return;
	}

	try {
		const data = await assignCandidateReviewer({
			userId: req.user.userId,
			workspaceId: Number(workspaceId),
			candidateId,
			reviewerId: Number(reviewerId),
		});

		res.status(200).json({ success: true, data });
	} catch (error) {
		sendError(res, error, 'candidate/assignReviewer', 'Failed to assign reviewer');
	}
}

export async function deleteCandidate(req: Request, res: Response): Promise<void> {
	if (!req.user?.userId) {
		res.status(401).json({ success: false, message: 'Unauthorized' });
		return;
	}

	const candidateId = Number(req.params.id);
	const workspaceId = Number(req.query.workspaceId ?? req.body?.workspaceId);

	if (!isDbId(candidateId)) {
		res.status(400).json({ success: false, message: 'Valid applicant id is required' });
		return;
	}

	if (!isDbId(workspaceId)) {
		res.status(400).json({ success: false, message: 'Valid workspaceId is required' });
		return;
	}

	try {
		const data = await softDeleteCandidate({
			userId: req.user.userId,
			workspaceId,
			candidateId,
		});

		res.status(200).json({ success: true, data });
	} catch (error) {
		sendError(res, error, 'candidate/deleteCandidate', 'Failed to delete applicant');
	}
}
