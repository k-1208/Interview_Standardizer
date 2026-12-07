import type { WorkspaceMembershipInfo } from '../middleware/tenant.middleware.js';
import { normalizeAiSummary } from '../utils/aiSummary.js';
import { HttpError, notFound } from '../utils/httpError.js';
import { prisma } from '../utils/prismaClient.js';
import { evaluationSourceFields, evaluationSourceVersion, type SummaryResult } from './candidateSummary.service.js';
import {
  candidateEvaluationQueue, EVALUATION_FAILED_MESSAGE, logEvaluationQueueError,
} from './queue/candidateEvaluation.queue.js';

type EvaluationStatus = SummaryResult | { state: 'idle' } | { state: 'failed'; message: string };

export async function getCandidateEvaluation(
  candidateId: number,
  membership: WorkspaceMembershipInfo,
  enqueue: boolean,
): Promise<EvaluationStatus> {
  const { workspaceId } = membership;
  const scope = {
    id: candidateId, workspaceId, isDeleted: false,
    ...(membership.role === 'reviewer' ? { assignedReviewerId: membership.userId } : {}),
  };
  const candidate = await prisma.candidate.findFirst({
    where: scope,
    select: { ...evaluationSourceFields, aiSummary: true },
  });
  if (!candidate) throw notFound('Candidate not found in this workspace.');
  const summary = normalizeAiSummary(candidate.aiSummary);
  if (summary?.activityRubric) return { state: 'ready', summary };
  if (!candidate.applicationStatus && !candidate.resumeKey && !candidate.resume) {
    return summary ? { state: 'ready', summary } : { state: 'unavailable' };
  }

  const version = evaluationSourceVersion(candidate);
  const jobId = `evaluation-${workspaceId}-${candidateId}-${version}`;
  let timeout: NodeJS.Timeout | undefined;
  let timedOut = false;
  const readOrEnqueue = async (): Promise<EvaluationStatus> => {
    const job = await candidateEvaluationQueue.getJob(jobId);
    const state = job && await job.getState();
    if (job && state === 'failed') {
      if (!enqueue) {
        const message = / Evaluation reference [\da-f-]{36}\.$/.test(job.failedReason || '')
          ? job.failedReason : EVALUATION_FAILED_MESSAGE;
        return { state: 'failed', message };
      }
      if (timedOut) return { state: 'failed', message: EVALUATION_FAILED_MESSAGE };
      await job.retry('failed', { resetAttemptsMade: true, resetAttemptsStarted: true }).catch(async (error: unknown) => {
        // Another request may have already requeued the job.
        if (await job.isFailed()) throw error;
      });
      return { state: 'pending' };
    }
    if (job && state === 'completed') {
      if (job.returnvalue === 'unavailable') return { state: 'unavailable' };
      // The worker may have saved the result after the API's first database read.
      const latest = await prisma.candidate.findFirst({
        where: scope,
        select: { ...evaluationSourceFields, aiSummary: true },
      });
      const saved = normalizeAiSummary(latest?.aiSummary);
      if (saved?.activityRubric) return { state: 'ready', summary: saved };
      if (!enqueue || timedOut || !latest || version !== evaluationSourceVersion(latest)) return { state: 'idle' };
      await job.retry('completed', { resetAttemptsMade: true, resetAttemptsStarted: true }).catch(async (error: unknown) => {
        if (await job.isCompleted()) throw error;
      });
      return { state: 'pending' };
    }
    if (job && state !== 'unknown') return { state: 'pending' };
    if (!enqueue || timedOut) return { state: 'idle' };

    await candidateEvaluationQueue.add('evaluate', { candidateId, workspaceId, version }, { jobId });
    return { state: 'pending' };
  };

  try {
    return await Promise.race([
      readOrEnqueue(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => {
          timedOut = true;
          reject(new Error('Evaluation queue request timed out'));
        }, 2_500);
      }),
    ]);
  } catch (error) {
    logEvaluationQueueError('queue_request_failed', error);
    throw new HttpError(503, 'The AI evaluation queue is temporarily unavailable. Please try again.');
  } finally {
    clearTimeout(timeout);
  }
}
