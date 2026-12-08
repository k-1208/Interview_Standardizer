import { prisma } from '../utils/prismaClient.js';
import { notifyCandidateAssigned } from './emailNotification.service.js';
import { normalizeAiSummary } from '../utils/aiSummary.js';
import { HttpError } from '../utils/httpError.js';
import { canImportNoPaperForms } from './nopaperforms.service.js';
import { noPaperFormsApplicationNumberField } from '../utils/nopaperformsApplication.js';

export type GetCandidateDetailInput = {
	userId: number;
	workspaceId: number;
	candidateId: number;
};

export async function getCandidateDetail({ userId, workspaceId, candidateId }: GetCandidateDetailInput) {
	const membership = await prisma.workspaceMember.findFirst({
		where: {
			userId,
			workspaceId,
		},
		select: {
			id: true,
			role: true,
			workspaceId: true,
		},
	});

	if (!membership) {
		throw new HttpError(403, 'User does not have access to this workspace');
	}

	const candidate = await prisma.candidate.findFirst({
		where: {
			id: candidateId,
			workspaceId,
			isDeleted: false,
			...(membership.role === 'reviewer' ? { assignedReviewerId: userId } : {}),
		},
		select: {
			id: true,
			name: true,
			email: true,
			resume: true,
			resumeKey: true,
			botId: true,
			board: true,
			grade10: true,
			grade12: true,
			gpa: true,
			degree: true,
			status: true,
			applicationStatus: true,
			shortlisted: true,
			summary: true,
			aiSummary: true,
			activities: true,
			achievements: true,
			strengths: true,
			growthAreas: true,
			skills: true,
			workspaceId: true,
			assignedReviewerId: true,
			assignedReviewer: {
				select: {
					id: true,
					name: true,
					email: true,
				},
			},
			createdAt: true,
			updatedAt: true,
			essays: {
				orderBy: { createdAt: 'asc' },
				select: {
					id: true,
					title: true,
					content: true,
					createdAt: true,
				},
			},
			parsedFields: {
				orderBy: { createdAt: 'asc' },
				select: {
					id: true,
					field: true,
					value: true,
					confidence: true,
					source: true,
					payload: true,
					createdAt: true,
				},
			},
			resumeFiles: {
				orderBy: { createdAt: 'asc' },
				select: {
					id: true,
					originalName: true,
					mimeType: true,
					size: true,
					resumeUrl: true,
					resumeKey: true,
					status: true,
					createdAt: true,
					updatedAt: true,
				},
			},
			academicRecords: {
				orderBy: { createdAt: 'asc' },
				select: {
					id: true,
					standard: true,
					schoolName: true,
					board: true,
					yearOfPassing: true,
					markingScheme: true,
					obtainedPercentageOrCgpa: true,
					createdAt: true,
					subjects: {
						orderBy: { createdAt: 'asc' },
						select: {
							id: true,
							subject: true,
							maximumMarksOrGrade: true,
							obtainedMarksOrGrade: true,
							createdAt: true,
						},
					},
				},
			},
			competitiveExams: {
				orderBy: { createdAt: 'asc' },
				select: {
					id: true,
					examName: true,
					status: true,
					testDate: true,
					rollNumber: true,
					totalScore: true,
					rankOrPercentile: true,
					result: true,
					createdAt: true,
					sectionScores: {
						orderBy: { createdAt: 'asc' },
						select: {
							id: true,
							section: true,
							score: true,
							createdAt: true,
						},
					},
				},
			},
			interviewQuestions: {
				orderBy: { createdAt: 'asc' },
				select: {
					id: true,
					category: true,
					difficulty: true,
					question: true,
					skillEvaluated: true,
					rationale: true,
					sourceText: true,
					confidence: true,
					tags: true,
					createdAt: true,
					updatedAt: true,
				},
			},
			interviewSessions: {
				orderBy: { dateGenerated: 'asc' },
				select: {
					id: true,
					version: true,
					dateGenerated: true,
					questionCount: true,
					status: true,
					generatedById: true,
				},
			},
		},
	});

	if (!candidate) {
		throw new HttpError(404, 'Applicant not found in this workspace');
	}

	const aiSummary = normalizeAiSummary(candidate.aiSummary);
	return {
		workspaceId,
		candidate: {
			...candidate,
			aiSummary,
			activityRubricPending: Boolean((candidate.applicationStatus || candidate.resumeKey || candidate.resume) && !aiSummary?.activityRubric),
		},
	};
}

export type GetCandidatesInput = {
	userId: number;
	workspaceId: number;
};

export type GetCandidateTranscriptAnalysisInput = {
	userId: number;
	workspaceId: number;
	candidateId: number;
};

export async function getCandidateTranscriptAnalysis({
	userId,
	workspaceId,
	candidateId,
}: GetCandidateTranscriptAnalysisInput) {
	const membership = await prisma.workspaceMember.findFirst({
		where: {
			userId,
			workspaceId,
		},
		select: {
			id: true,
			role: true,
		},
	});

	if (!membership) {
		throw new HttpError(403, 'User does not have access to this workspace');
	}

	const candidate = await prisma.candidate.findFirst({
		where: {
			id: candidateId,
			workspaceId,
			isDeleted: false,
			...(membership.role === 'reviewer' ? { assignedReviewerId: userId } : {}),
		},
		select: {
			id: true,
		},
	});

	if (!candidate) {
		throw new HttpError(404, 'Applicant not found in this workspace');
	}

	const analysis = await prisma.transcriptAnalysis.findFirst({
		where: { candidateId: candidate.id },
		orderBy: { createdAt: 'desc' },
		select: {
			id: true,
			botId: true,
			recordingId: true,
			transcriptId: true,
			summary: true,
			questionsAsked: true,
			questionAnswerPairs: true,
			createdAt: true,
		},
	});

	const normalizedAnalysis = analysis
		? {
			...analysis,
			summary: typeof analysis.summary === 'string' ? analysis.summary : null,
			questionsAsked: Array.isArray(analysis.questionsAsked)
				? analysis.questionsAsked.filter(
						(item): item is string => typeof item === 'string' && item.trim().length > 0
					)
				: [],
			questionAnswerPairs: Array.isArray(analysis.questionAnswerPairs)
				? analysis.questionAnswerPairs
						.map((pair) => {
							const pairObject = pair && typeof pair === 'object'
								? (pair as Record<string, unknown>)
								: null;
							const question =
								pairObject && typeof pairObject.question === 'string'
									? pairObject.question.trim()
									: '';
							const answer =
								pairObject && typeof pairObject.answer === 'string'
									? pairObject.answer.trim()
									: '';
							return { question, answer };
						})
						.filter((pair) => pair.question.length > 0)
				: [],
		}
		: null;

	return {
		workspaceId,
		candidateId: candidate.id,
		analysis: normalizedAnalysis,
	};
}

export async function getCandidates({ userId, workspaceId }: GetCandidatesInput) {
	const membership = await prisma.workspaceMember.findFirst({
		where: {
			userId,
			workspaceId,
		},
		select: {
			id: true,
			role: true,
			workspace: { select: { slug: true } },
		},
	});

	if (!membership) {
		throw new HttpError(403, 'User does not have access to this workspace');
	}

	const whereClause: { workspaceId: number; isDeleted: boolean; assignedReviewerId?: number } = {
		workspaceId,
		isDeleted: false,
	};
	if (membership.role === 'reviewer') {
		whereClause.assignedReviewerId = userId;
	}

	const candidates = await prisma.candidate.findMany({
		where: whereClause,
		orderBy: { updatedAt: 'desc' },
		select: {
			id: true,
			name: true,
			email: true,
			board: true,
			degree: true,
			grade10: true,
			grade12: true,
			gpa: true,
			status: true,
			applicationStatus: true,
			shortlisted: true,
			assignedReviewerId: true,
			parsedFields: {
				where: noPaperFormsApplicationNumberField,
				orderBy: { id: 'desc' },
				take: 1,
				select: { value: true },
			},
			assignedReviewer: {
				select: {
					id: true,
					name: true,
					email: true,
				},
			},
			createdAt: true,
			updatedAt: true,
			_count: { select: { interviewQuestions: true } },
		},
	});

	return {
		workspaceId,
		userRole: membership.role,
		canImportNoPaperForms: membership.role !== 'reviewer' && canImportNoPaperForms(membership.workspace.slug),
		candidates: candidates.map(({ parsedFields, _count, ...candidate }) => ({
			...candidate,
			applicationNumber: parsedFields[0]?.value ?? null,
			questionCount: _count.interviewQuestions,
		})),
	};
}

export type AssignReviewerInput = {
	userId: number;
	workspaceId: number;
	candidateId: number;
	reviewerId: number;
};

export async function assignCandidateReviewer({
	userId,
	workspaceId,
	candidateId,
	reviewerId,
}: AssignReviewerInput) {
	const membership = await prisma.workspaceMember.findFirst({
		where: { userId, workspaceId },
		select: { role: true },
	});

	if (!membership || !['super_admin', 'admin'].includes(membership.role)) {
		throw new HttpError(403, 'Only super_admin and admin users can assign applicant reviewers');
	}

	const candidate = await prisma.candidate.findFirst({
		where: { id: candidateId, workspaceId, isDeleted: false },
		select: { id: true },
	});

	if (!candidate) {
		throw new HttpError(404, 'Applicant not found in this workspace');
	}

	const reviewerMembership = await prisma.workspaceMember.findFirst({
		where: { userId: reviewerId, workspaceId },
		select: { userId: true },
	});

	if (!reviewerMembership) {
		throw new HttpError(400, 'Selected reviewer is not a member of this workspace');
	}

	const updatedCandidate = await prisma.candidate.update({
		where: { id: candidateId },
		data: { assignedReviewerId: reviewerId },
		select: {
			id: true,
			name: true,
			email: true,
			assignedReviewer: {
				select: { id: true, name: true, email: true },
			},
		},
	});

	// Trigger email notification to assigned reviewer asynchronously
	notifyCandidateAssigned({
		candidateId,
		reviewerId,
		workspaceId,
	}).catch((err: unknown) => console.error('[assignCandidateReviewer] Failed to trigger notification:', err));

	return updatedCandidate;
}


export type SoftDeleteCandidateInput = {
	userId: number;
	workspaceId: number;
	candidateId: number;
};

/**
 * Soft delete: the candidate row (and all related data) stays in the database,
 * it is only flagged as deleted so it no longer shows up anywhere in the app.
 */
export async function softDeleteCandidate({ userId, workspaceId, candidateId }: SoftDeleteCandidateInput) {
	const membership = await prisma.workspaceMember.findFirst({
		where: { userId, workspaceId },
		select: { role: true },
	});

	if (!membership || !['super_admin', 'admin'].includes(membership.role)) {
		throw new HttpError(403, 'Only super_admin and admin users can delete applicants');
	}

	const result = await prisma.candidate.updateMany({
		where: { id: candidateId, workspaceId, isDeleted: false },
		data: {
			isDeleted: true,
			deletedAt: new Date(),
			deletedById: userId,
		},
	});

	if (result.count === 0) {
		throw new HttpError(404, 'Applicant not found in this workspace');
	}

	return { id: candidateId, deleted: true };
}
