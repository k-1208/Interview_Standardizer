import { setTimeout as delay } from 'node:timers/promises';
import { DelayedError, UnrecoverableError, Worker } from 'bullmq';
import { redisConnection } from '../../config/redis.js';
import { CandidateEvaluationError, generateCandidateEvaluation } from '../candidateSummary.service.js';
import {
  CANDIDATE_EVALUATION_QUEUE_NAME, candidateEvaluationQueue, EVALUATION_FAILED_MESSAGE, logEvaluationQueueError,
  type CandidateEvaluationJob, type CandidateEvaluationOutcome,
} from './candidateEvaluation.queue.js';

let worker: Worker<CandidateEvaluationJob, CandidateEvaluationOutcome> | undefined;
const stopping = new AbortController();

export function startCandidateEvaluationWorker() {
  if (worker) return;
  worker = new Worker<CandidateEvaluationJob, CandidateEvaluationOutcome>(
    CANDIDATE_EVALUATION_QUEUE_NAME,
    async (job, token) => {
      try {
        const result = await generateCandidateEvaluation(job.data, {
          id: job.id, attempt: job.attemptsMade + 1, queuedAt: job.timestamp,
        });
        if (result.state !== 'pending') return result.state;

        // A previous process can still hold the database lease after a Redis stall.
        await job.moveToDelayed(Date.now() + 5_000, token);
      } catch (error) {
        if (error instanceof CandidateEvaluationError) {
          if (error.retryable) throw error;
          throw new UnrecoverableError(error.message);
        }
        logEvaluationQueueError('job_error', error);
        throw new UnrecoverableError(EVALUATION_FAILED_MESSAGE);
      }
      throw new DelayedError();
    },
    { connection: redisConnection, concurrency: 1, autorun: false },
  );
  let lastConnectionLog = -Infinity;
  worker.on('error', (error) => {
    if (Date.now() - lastConnectionLog < 30_000) return;
    lastConnectionLog = Date.now();
    logEvaluationQueueError('worker_error', error);
  });
  worker.on('failed', (job, error) => {
    console.warn(JSON.stringify({
      timestamp: new Date().toISOString(), event: 'candidate_evaluation.job_attempt_failed', jobId: job?.id,
      attempt: job?.attemptsMade, maxAttempts: job?.opts.attempts,
      terminal: error instanceof UnrecoverableError || (job && job.attemptsMade >= (job.opts.attempts ?? 1)),
    }));
  });

  void runWorker(worker).catch((error: unknown) => {
    if (!stopping.signal.aborted) logEvaluationQueueError('worker_stopped', error);
  });
}

async function runWorker(instance: Worker<CandidateEvaluationJob, CandidateEvaluationOutcome>) {
  let lastSetupLog = -Infinity;
  while (!stopping.signal.aborted) {
    try {
      await candidateEvaluationQueue.setGlobalConcurrency(1);
      break;
    } catch (error) {
      if (Date.now() - lastSetupLog >= 30_000) {
        lastSetupLog = Date.now();
        logEvaluationQueueError('worker_setup_failed', error);
      }
      await delay(5_000, undefined, { signal: stopping.signal });
    }
  }
  if (!stopping.signal.aborted) await instance.run();
}

export async function stopCandidateEvaluationWorker() {
  stopping.abort();
  await worker?.close();
}
