import { Queue } from 'bullmq';
import { redisConnection } from '../../config/redis.js';

export const CANDIDATE_EVALUATION_QUEUE_NAME = process.env.CANDIDATE_EVALUATION_QUEUE_NAME || 'candidate-evaluation';

export type CandidateEvaluationJob = {
  candidateId: number;
  workspaceId: number;
  version: string;
};

export type CandidateEvaluationOutcome = 'ready' | 'unavailable';
export const EVALUATION_FAILED_MESSAGE = 'The AI evaluation failed. Please try again.';

export const candidateEvaluationQueue = new Queue<CandidateEvaluationJob, CandidateEvaluationOutcome>(
  CANDIDATE_EVALUATION_QUEUE_NAME,
  {
    connection: {
      ...redisConnection,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 2_000,
      commandTimeout: 2_000,
    },
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: 'fixed', delay: 10_000 },
      removeOnComplete: { age: 86_400, count: 2_000 },
      removeOnFail: { age: 86_400, count: 2_000 },
    },
  },
);

export function logEvaluationQueueError(event: string, error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
    && /^[A-Z][A-Z0-9_]{0,39}$/.test(error.code) ? error.code : undefined;
  console.warn(JSON.stringify({ timestamp: new Date().toISOString(), event: `candidate_evaluation.${event}`, code }));
}

let lastConnectionLog = -Infinity;
candidateEvaluationQueue.on('error', (error) => {
  if (Date.now() - lastConnectionLog < 30_000) return;
  lastConnectionLog = Date.now();
  logEvaluationQueueError('queue_connection_error', error);
});
