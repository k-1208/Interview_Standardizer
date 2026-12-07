import { Queue } from 'bullmq';
import { redisConnection } from '../../config/redis.js';
import type { ApplicationImportFilter } from '../nopaperforms.service.js';

export const NOPAPERFORMS_IMPORT_QUEUE = process.env.NOPAPERFORMS_IMPORT_QUEUE_NAME || 'nopaperforms-import';

export type NoPaperFormsImportJob = {
  workspaceId: number;
  runId: string;
  filter: ApplicationImportFilter;
};

export const noPaperFormsImportQueue = new Queue<NoPaperFormsImportJob>(NOPAPERFORMS_IMPORT_QUEUE, {
  connection: {
    ...redisConnection,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 2_000,
    commandTimeout: 2_000,
  },
  defaultJobOptions: {
    attempts: 5,
    backoff: { type: 'nopaperforms' },
    removeOnComplete: { age: 86_400 },
    removeOnFail: { age: 604_800 },
  },
});

let lastErrorLog = -Infinity;
export function logImportQueueError() {
  if (Date.now() - lastErrorLog < 30_000) return;
  lastErrorLog = Date.now();
  console.warn('[nopaperforms] queue connection or worker error');
}

noPaperFormsImportQueue.on('error', logImportQueueError);
