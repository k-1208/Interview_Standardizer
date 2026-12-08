import { Queue } from 'bullmq';
import { redisConnection } from '../../config/redis.js';
import type { ApplicationImportFilter } from '../nopaperforms.service.js';

export const NOPAPERFORMS_IMPORT_QUEUE = process.env.NOPAPERFORMS_IMPORT_QUEUE_NAME || 'nopaperforms-import';

export type NoPaperFormsImportRun = {
  workspaceId: number;
  runId: string;
  filter: ApplicationImportFilter;
};

/** Fired by the job scheduler; it only starts (or resumes) an import run. */
export type NoPaperFormsScheduledSync = { scheduled: true };

export type NoPaperFormsImportJob = NoPaperFormsImportRun | NoPaperFormsScheduledSync;

export const SCHEDULED_SYNC_JOB = 'scheduled-sync';
const SCHEDULER_ID = 'nopaperforms-sync';

// Every 3 hours on the hour by default. Set NOPAPERFORMS_SYNC_CRON=off to disable.
const syncCron = () => process.env.NOPAPERFORMS_SYNC_CRON?.trim() || '0 */3 * * *';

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

/** Registers (or updates/removes) the repeating sync. Safe to call from every worker process. */
export async function scheduleNoPaperFormsSync() {
  const pattern = syncCron();
  if (pattern === 'off') {
    await noPaperFormsImportQueue.removeJobScheduler(SCHEDULER_ID);
    return null;
  }
  await noPaperFormsImportQueue.upsertJobScheduler(
    SCHEDULER_ID,
    { pattern, tz: process.env.NOPAPERFORMS_SYNC_TZ?.trim() || 'Asia/Kolkata' },
    {
      name: SCHEDULED_SYNC_JOB,
      data: { scheduled: true },
      opts: { attempts: 1, removeOnComplete: { count: 50 }, removeOnFail: { count: 50 } },
    },
  );
  return pattern;
}
