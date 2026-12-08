import type { CandidateStatus } from '../../generated/prisma/enums.js';
import { prisma } from '../utils/prismaClient.js';
import { notFound } from '../utils/httpError.js';
import { normalizeAiSummary } from '../utils/aiSummary.js';
import { ACTIVITY_RUBRIC_VERSION } from '../utils/activityEvaluation.js';
import { noPaperFormsApplicationNumberField } from '../utils/nopaperformsApplication.js';
import type { WorkspaceMembershipInfo } from '../middleware/tenant.middleware.js';

export const CANDIDATE_STATUSES = ['pending', 'reviewed', 'interviewing', 'completed'] as const satisfies readonly CandidateStatus[];

// A current-rubric ECA/CCA score is stored inside the aiSummary JSON text.
const scoredWhere = { aiSummary: { contains: `"activityRubric":{"version":"${ACTIVITY_RUBRIC_VERSION}"` } };
const SHORTLIST_LIMIT = 500;

/** Everything the Overview page needs, in one request. Reviewers only see their assigned applicants. */
export async function getWorkspaceOverview(membership: WorkspaceMembershipInfo) {
  const base = {
    workspaceId: membership.workspaceId,
    isDeleted: false,
    ...(membership.role === 'reviewer' ? { assignedReviewerId: membership.userId } : {}),
  };
  const shortlisted = { ...base, shortlisted: true };
  const hasQuestions = { interviewQuestions: { some: {} } };

  const [
    total, applicationsCompleted, shortlistedCount, scored, withQuestions, byStatus,
    shortlistedScored, shortlistedWithQuestions, shortlistedRows, recent, sync,
  ] = await Promise.all([
    prisma.candidate.count({ where: base }),
    prisma.candidate.count({ where: { ...base, applicationStatus: 'completed' } }),
    prisma.candidate.count({ where: shortlisted }),
    prisma.candidate.count({ where: { ...base, ...scoredWhere } }),
    prisma.candidate.count({ where: { ...base, ...hasQuestions } }),
    prisma.candidate.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
    prisma.candidate.count({ where: { ...shortlisted, ...scoredWhere } }),
    prisma.candidate.count({ where: { ...shortlisted, ...hasQuestions } }),
    prisma.candidate.findMany({
      where: shortlisted,
      take: SHORTLIST_LIMIT,
      orderBy: { name: 'asc' },
      select: {
        id: true, name: true, status: true, grade12: true, aiSummary: true,
        _count: { select: { interviewQuestions: true } },
        parsedFields: { where: noPaperFormsApplicationNumberField, orderBy: { id: 'desc' }, take: 1, select: { value: true } },
      },
    }),
    prisma.candidate.findMany({
      where: base,
      orderBy: { updatedAt: 'desc' },
      take: 6,
      select: {
        id: true, name: true, status: true, updatedAt: true, shortlisted: true,
        parsedFields: { where: noPaperFormsApplicationNumberField, orderBy: { id: 'desc' }, take: 1, select: { value: true } },
      },
    }),
    membership.role === 'reviewer'
      ? Promise.resolve(null)
      : prisma.noPaperFormsImport.findUnique({
        where: { workspaceId: membership.workspaceId },
        select: { completedAt: true, fetched: true, created: true, updated: true },
      }),
  ]);

  const statusCounts = Object.fromEntries(CANDIDATE_STATUSES.map((status) => [status, 0])) as Record<CandidateStatus, number>;
  for (const row of byStatus) statusCounts[row.status] = row._count._all;

  const shortlistedApplicants = shortlistedRows.map((row) => {
    const rubric = normalizeAiSummary(row.aiSummary)?.activityRubric;
    return {
      id: row.id,
      name: row.name,
      applicationNumber: row.parsedFields[0]?.value ?? null,
      status: row.status,
      grade12: row.grade12,
      questionCount: row._count.interviewQuestions,
      activityScore: rubric ? rubric.total : null,
    };
  });

  return {
    totals: { total, applicationsCompleted, shortlisted: shortlistedCount, scored, withQuestions },
    statusCounts,
    shortlist: {
      total: shortlistedCount,
      scored: shortlistedScored,
      withQuestions: shortlistedWithQuestions,
      reviewed: shortlistedRows.filter((row) => row.status !== 'pending').length,
      interviewDone: shortlistedRows.filter((row) => row.status === 'completed').length,
    },
    shortlistedApplicants,
    recentApplicants: recent.map(({ parsedFields, ...row }) => ({ ...row, applicationNumber: parsedFields[0]?.value ?? null })),
    lastSync: sync?.completedAt ? sync : null,
  };
}

/** Set an applicant's review status. Reviewers may only change applicants assigned to them. */
export async function setCandidateStatus(membership: WorkspaceMembershipInfo, candidateId: number, status: CandidateStatus) {
  const updated = await prisma.candidate.updateMany({
    where: {
      id: candidateId,
      workspaceId: membership.workspaceId,
      isDeleted: false,
      ...(membership.role === 'reviewer' ? { assignedReviewerId: membership.userId } : {}),
    },
    data: { status },
  });
  if (!updated.count) throw notFound('Applicant not found');
  return { id: candidateId, status };
}
