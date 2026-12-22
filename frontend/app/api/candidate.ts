const BACKEND_BASE_URL =
	process.env.NEXT_PUBLIC_BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

interface ApiResponse<T> {
	success: boolean;
	message?: string;
	data?: T;
}

export type ApplicationStatus = 'completed' | 'pending';
export type ApplicationStatusFilter = 'all' | ApplicationStatus;

export type CandidateAiSummary = {
	summary: string;
	keyInsights: string[];
	growthAreas: string[];
	activityRubric?: {
		version: string;
		eca: ActivityRubricDomain;
		cca: ActivityRubricDomain;
		/** eca.score + cca.score, out of 15. */
		total: { score: number; maximum: number };
		lowOpportunityBonus: 0 | 2 | null;
		reviewNotes: string[];
	};
};

/** score = highest tier reached (ECA out of 7, CCA out of 8); ratings = every credited achievement, strongest first. */
export type ActivityRubricDomain = {
	score: number;
	maximum: number;
	ratings: Array<{
		criterionId: string;
		title: string;
		score: number;
		criterion: string;
		rationale: string;
		evidence: Array<{ sourceId: string; quote: string }>;
		footnotes: string[];
	}>;
};

type CandidateAiSummaryResponse =
	| { state: 'ready'; summary: CandidateAiSummary }
	| { state: 'pending' }
	| { state: 'idle' }
	| { state: 'failed'; message: string }
	| { state: 'unavailable' };

export interface CandidateListItem {
	id: number;
	name: string;
	applicationNumber: string | null;
	board: string;
	grade10: string;
	grade12: string;
	gpa?: string | null;
	status: string;
	applicationStatus: ApplicationStatus | null;
	shortlisted?: boolean;
	/** Interview questions generated for this applicant. */
	questionCount?: number;
	degree?: string | null;
	assignedReviewerId?: number | null;
	assignedReviewer?: {
		id: number;
		name: string | null;
		email?: string | null;
	} | null;
	createdAt: string;
	updatedAt: string;
}

export interface CandidateListResponse {
	workspaceId: number;
	userRole?: string;
	canImportNoPaperForms: boolean;
	candidates: CandidateListItem[];
}

export const getCandidates = async (workspaceId: number) => {
	const response = await fetch(`${BACKEND_BASE_URL}/api/candidates?workspaceId=${workspaceId}`, {
		credentials: 'include',
		headers: {
			'Content-Type': 'application/json',
			'ngrok-skip-browser-warning': 'true',
			'X-Requested-With': 'XMLHttpRequest',
		},
	});

	const raw = (await response.json().catch(() => ({}))) as ApiResponse<CandidateListResponse>;

	if (!response.ok || !raw.success || !raw.data) {
		throw new Error(raw.message || 'Failed to load applicants');
	}

	return raw.data;
};

export type ApplicationImportStatus = {
	runId: string;
	statusFilter: ApplicationStatusFilter;
	state: 'queued' | 'running' | 'retrying' | 'completed' | 'failed';
	restarted: boolean;
	message?: string;
	fetched: number;
	pages: number;
	created: number;
	updated: number;
	unchanged: number;
	skipped: number;
	completedAt?: string | null;
};

export async function importNoPaperFormsCandidates(workspaceId: number, applicationStatus: ApplicationStatusFilter) {
	const response = await fetch(`${BACKEND_BASE_URL}/api/candidates/import/nopaperforms`, {
		method: 'POST',
		credentials: 'include',
		headers: {
			'Content-Type': 'application/json',
			'ngrok-skip-browser-warning': 'true',
			'X-Requested-With': 'XMLHttpRequest',
		},
		body: JSON.stringify({ workspaceId, applicationStatus }),
	});
	const raw = await response.json().catch(() => ({})) as ApiResponse<ApplicationImportStatus>;
	if (!response.ok || !raw.success || !raw.data) {
		throw new Error(raw.message || 'Unable to sync applicants from NoPaperForms.');
	}
	return raw.data;
}

export async function getNoPaperFormsImportStatus(workspaceId: number) {
	const response = await fetch(`${BACKEND_BASE_URL}/api/candidates/import/nopaperforms?workspaceId=${workspaceId}`, {
		credentials: 'include',
		cache: 'no-store',
		headers: {
			'ngrok-skip-browser-warning': 'true',
			'X-Requested-With': 'XMLHttpRequest',
		},
	});
	const raw = await response.json().catch(() => ({})) as ApiResponse<ApplicationImportStatus | null>;
	if (!response.ok || !raw.success || raw.data === undefined) {
		throw new Error(raw.message || 'Unable to check the NoPaperForms sync.');
	}
	return raw.data;
}

export interface CandidateDetailResponse {
	workspaceId: number;
	candidate: {
		id: number;
		name: string;
		email: string;
		resume: string | null;
		resumeKey: string | null;
		board: string;
		grade10: string;
		grade12: string;
		gpa: string;
		degree: string;
		status: string;
		applicationStatus: ApplicationStatus | null;
		shortlisted?: boolean;
		summary: string | null;
		aiSummary?: CandidateAiSummary | null;
		activityRubricPending: boolean;
		/** False for a reviewer viewing an applicant who isn't assigned to them. */
		canEdit: boolean;
		activities: string[];
		achievements: string[];
		strengths: string[];
		growthAreas: string[];
		skills: string[];
		workspaceId: number;
		createdAt: string;
		updatedAt: string;
		essays?: Array<{
			id: number;
			title: string;
			content: string;
			createdAt: string;
		}>;
		parsedFields: Array<{
			id: number;
			field: string;
			value: string;
			confidence: 'high' | 'medium' | 'low';
			source: string;
			payload: unknown;
			createdAt: string;
		}>;
		resumeFiles: Array<{
			id: number;
			originalName: string;
			mimeType: string;
			size: number;
			resumeUrl: string;
			resumeKey: string;
			status: string;
			createdAt: string;
			updatedAt: string;
		}>;
		academicRecords: Array<{
			id: number;
			standard: string;
			schoolName: string;
			board: string;
			yearOfPassing: string;
			markingScheme: string;
			obtainedPercentageOrCgpa: string;
			createdAt: string;
			subjects: Array<{
				id: number;
				subject: string;
				maximumMarksOrGrade: string;
				obtainedMarksOrGrade: string;
				createdAt: string;
			}>;
		}>;
		competitiveExams: Array<{
			id: number;
			examName: string;
			status: string;
			testDate: string;
			rollNumber: string;
			totalScore: string;
			rankOrPercentile: string;
			result: string;
			createdAt: string;
			sectionScores: Array<{
				id: number;
				section: string;
				score: string;
				createdAt: string;
			}>;
		}>;
		interviewQuestions: Array<{
			id: string;
			category: string;
			difficulty: string;
			question: string;
			skillEvaluated: string;
			rationale: string;
			sourceText: string | null;
			confidence: number | null;
			tags: unknown;
			createdAt: string;
			updatedAt: string;
		}>;
		interviewSessions: Array<{
			id: string;
			version: string;
			dateGenerated: string;
			questionCount: number;
			status: string;
			generatedById: number;
		}>;
	};
}

export interface TranscriptAnalysisItem {
	id: number;
	botId: string | null;
	recordingId: string | null;
	transcriptId: string | null;
	summary: string | null;
	questionsAsked: string[];
	questionAnswerPairs?: Array<{ question: string; answer: string }>;
	createdAt: string;
}

export interface CandidateTranscriptAnalysisResponse {
	workspaceId: number;
	candidateId: number;
	analysis: TranscriptAnalysisItem | null;
}

export const getCandidateById = async (candidateId: number, workspaceId: number) => {
	const response = await fetch(
		`${BACKEND_BASE_URL}/api/candidates/${candidateId}?workspaceId=${workspaceId}`,
		{
			credentials: 'include',
			headers: {
				'Content-Type': 'application/json',
				'ngrok-skip-browser-warning': 'true',
				'X-Requested-With': 'XMLHttpRequest',
			},
		}
	);

	const raw = (await response.json().catch(() => ({}))) as ApiResponse<CandidateDetailResponse>;

	if (!response.ok || !raw.success || !raw.data) {
		throw new Error(raw.message || 'Failed to load applicant');
	}

	return raw.data;
};

export async function requestCandidateAiSummary(candidateId: number, workspaceId: number, enqueue: boolean, signal: AbortSignal) {
	const url = `${BACKEND_BASE_URL}/api/candidates/${candidateId}/ai-summary`;
	const response = await fetch(enqueue ? url : `${url}?workspaceId=${workspaceId}`, {
		method: enqueue ? 'POST' : 'GET',
		credentials: 'include',
		signal,
		cache: 'no-store',
		headers: {
			'Content-Type': 'application/json',
			'ngrok-skip-browser-warning': 'true',
			'X-Requested-With': 'XMLHttpRequest',
		},
		body: enqueue ? JSON.stringify({ workspaceId }) : undefined,
	});
	const raw = await response.json().catch(() => ({})) as ApiResponse<CandidateAiSummaryResponse>;
	if (!response.ok || !raw.success || !raw.data) {
		throw new Error(raw.message || 'The AI summary could not be loaded.');
	}
	return raw.data;
}

export type ActivitySummaries = { eca: string; cca: string; leadership: string };

export async function requestActivitySummaries(candidateId: number, workspaceId: number, signal: AbortSignal, regenerate = false) {
	const response = await fetch(`${BACKEND_BASE_URL}/api/candidates/${candidateId}/activity-summaries`, {
		method: 'POST',
		credentials: 'include',
		signal,
		headers: {
			'Content-Type': 'application/json',
			'ngrok-skip-browser-warning': 'true',
			'X-Requested-With': 'XMLHttpRequest',
		},
		body: JSON.stringify({ workspaceId, regenerate }),
	});
	const raw = await response.json().catch(() => ({})) as ApiResponse<ActivitySummaries>;
	if (!response.ok || !raw.success || !raw.data) {
		throw new Error(raw.message || 'The AI activity summaries could not be loaded.');
	}
	return raw.data;
}

export const getCandidateTranscriptAnalysis = async (candidateId: number, workspaceId: number) => {
	const response = await fetch(
		`${BACKEND_BASE_URL}/api/candidates/${candidateId}/transcript-analysis?workspaceId=${workspaceId}`,
		{
			credentials: 'include',
			headers: {
				'Content-Type': 'application/json',
				'ngrok-skip-browser-warning': 'true',
				'X-Requested-With': 'XMLHttpRequest',
			},
		}
	);

	const raw = (await response.json().catch(() => ({}))) as ApiResponse<CandidateTranscriptAnalysisResponse>;

	if (!response.ok || !raw.success || !raw.data) {
		throw new Error(raw.message || 'Failed to load transcript analysis');
	}

	return raw.data;
};

export const assignReviewer = async (candidateId: number, workspaceId: number, reviewerId: number) => {
	const response = await fetch(
		`${BACKEND_BASE_URL}/api/candidates/${candidateId}/assign`,
		{
			method: 'POST',
			credentials: 'include',
			headers: {
				'Content-Type': 'application/json',
				'ngrok-skip-browser-warning': 'true',
				'X-Requested-With': 'XMLHttpRequest',
			},
			body: JSON.stringify({ workspaceId, reviewerId }),
		}
	);

	const raw = (await response.json().catch(() => ({}))) as ApiResponse<unknown>;

	if (!response.ok || !raw.success) {
		throw new Error(raw.message || 'Failed to assign reviewer');
	}

	return raw.data;
};
// Soft delete: the backend only flags the candidate as deleted; data is retained.
export const deleteCandidate = async (candidateId: number, workspaceId: number) => {
	const response = await fetch(
		`${BACKEND_BASE_URL}/api/candidates/${candidateId}?workspaceId=${workspaceId}`,
		{
			method: 'DELETE',
			credentials: 'include',
			headers: {
				'Content-Type': 'application/json',
				'ngrok-skip-browser-warning': 'true',
				'X-Requested-With': 'XMLHttpRequest',
			},
		}
	);

	const raw = (await response.json().catch(() => ({}))) as ApiResponse<{ id: number; deleted: boolean }>;

	if (!response.ok || !raw.success) {
		throw new Error(raw.message || 'Failed to delete applicant');
	}

	return raw.data;
};

// ─── Review status and overview ─────────────────────────────────────────────

export type ReviewStatus = 'pending' | 'reviewed' | 'interviewing' | 'completed';

const jsonHeaders = {
	'Content-Type': 'application/json',
	'ngrok-skip-browser-warning': 'true',
	'X-Requested-With': 'XMLHttpRequest',
};

export async function updateCandidateStatus(candidateId: number, workspaceId: number, status: ReviewStatus) {
	const response = await fetch(`${BACKEND_BASE_URL}/api/candidates/${candidateId}/status`, {
		method: 'PATCH',
		credentials: 'include',
		headers: jsonHeaders,
		body: JSON.stringify({ workspaceId, status }),
	});
	const raw = (await response.json().catch(() => ({}))) as ApiResponse<{ id: number; status: ReviewStatus }>;
	if (!response.ok || !raw.success || !raw.data) throw new Error(raw.message || 'Could not update the review status');
	return raw.data;
}

export interface WorkspaceOverview {
	totals: { total: number; applicationsCompleted: number; shortlisted: number; scored: number; withQuestions: number };
	statusCounts: Record<ReviewStatus, number>;
	shortlist: { total: number; scored: number; withQuestions: number; reviewed: number; interviewDone: number };
	shortlistedApplicants: Array<{
		id: number;
		name: string;
		applicationNumber: string | null;
		status: ReviewStatus;
		grade12: string | null;
		questionCount: number;
		activityScore: { score: number; maximum: number } | null;
	}>;
	recentApplicants: Array<{
		id: number;
		name: string;
		applicationNumber: string | null;
		status: ReviewStatus;
		shortlisted: boolean;
		updatedAt: string;
	}>;
	lastSync: { completedAt: string; fetched: number; created: number; updated: number } | null;
}

export async function getWorkspaceOverview(workspaceId: number, signal?: AbortSignal) {
	const response = await fetch(`${BACKEND_BASE_URL}/api/candidates/overview?workspaceId=${workspaceId}`, {
		credentials: 'include',
		cache: 'no-store',
		headers: jsonHeaders,
		signal,
	});
	const raw = (await response.json().catch(() => ({}))) as ApiResponse<WorkspaceOverview>;
	if (!response.ok || !raw.success || !raw.data) throw new Error(raw.message || 'Could not load the overview');
	return raw.data;
}
