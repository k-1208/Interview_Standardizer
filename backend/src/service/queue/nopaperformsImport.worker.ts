import { setTimeout as delay } from 'node:timers/promises';
import { UnrecoverableError, Worker } from 'bullmq';
import { redisConnection } from '../../config/redis.js';
import { HttpError } from '../../utils/httpError.js';
import { NoPaperFormsReadError, runNoPaperFormsImport } from '../nopaperforms.service.js';
import {
  logImportQueueError, NOPAPERFORMS_IMPORT_QUEUE, noPaperFormsImportQueue, scheduleNoPaperFormsSync,
  SCHEDULED_SYNC_JOB, type NoPaperFormsImportJob,
} from './nopaperformsImport.queue.js';

let worker: Worker<NoPaperFormsImportJob> | undefined;
const stopping = new AbortController();

export function startNoPaperFormsImportWorker() {
  if (worker || !process.env.NOPAPERFORMS_ACCESS_KEY || !process.env.NOPAPERFORMS_SECRET_KEY) return;
  const instance = new Worker<NoPaperFormsImportJob>(
    NOPAPERFORMS_IMPORT_QUEUE,
    async (job, _token, signal) => {
      if (job.name === SCHEDULED_SYNC_JOB || 'scheduled' in job.data) {
        // Imported lazily: the import service imports this worker's queue module.
        const { startScheduledNoPaperFormsSync } = await import('../nopaperformsImport.service.js');
        try {
          await startScheduledNoPaperFormsSync();
        } catch (error) {
          console.warn('[nopaperforms] scheduled sync could not start', error instanceof Error ? error.message : error);
          throw new UnrecoverableError('Scheduled sync could not start.');
        }
        return;
      }
      try {
        const { workspaceId, runId, filter } = job.data;
        const importSignal = signal ? AbortSignal.any([signal, stopping.signal]) : stopping.signal;
        await runNoPaperFormsImport(workspaceId, runId, filter, importSignal);
      } catch (error) {
        if (error instanceof NoPaperFormsReadError && error.retryable) throw error;
        if (error instanceof HttpError || error instanceof NoPaperFormsReadError) {
          throw new UnrecoverableError(error.message);
        }
        if (!stopping.signal.aborted) {
          console.warn('[nopaperforms] import attempt failed', { workspaceId: 'workspaceId' in job.data ? job.data.workspaceId : undefined, attempt: job.attemptsMade + 1 });
        }
        throw new Error('The import was interrupted. Saved pages can be resumed.');
      }
    },
    {
      connection: redisConnection,
      concurrency: 1,
      autorun: false,
      settings: {
        backoffStrategy: (attemptsMade, _type, error) => {
          const backoff = 5_000 * 2 ** (attemptsMade - 1) + Math.floor(Math.random() * 1_000);
          return Math.max(backoff, error instanceof NoPaperFormsReadError ? error.retryAfterMs : 0);
        },
      },
    },
  );
  worker = instance;
  instance.on('error', logImportQueueError);
  void runWorker(instance).catch(() => {
    if (!stopping.signal.aborted) logImportQueueError();
  });
}

async function runWorker(instance: Worker<NoPaperFormsImportJob>) {
  while (!stopping.signal.aborted) {
    try {
      await noPaperFormsImportQueue.setGlobalConcurrency(1);
      const pattern = await scheduleNoPaperFormsSync();
      console.log(pattern ? `[nopaperforms] applicant sync scheduled (${pattern})` : '[nopaperforms] scheduled applicant sync is off');
      break;
    } catch {
      logImportQueueError();
      await delay(5_000, undefined, { signal: stopping.signal });
    }
  }
  if (!stopping.signal.aborted) await instance.run();
}

export async function stopNoPaperFormsImportWorker() {
  stopping.abort();
  await worker?.close();
}
