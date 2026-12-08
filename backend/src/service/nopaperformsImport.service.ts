import { randomUUID } from 'node:crypto';
import type { NoPaperFormsImport } from '../../generated/prisma/client.js';
import { prisma } from '../utils/prismaClient.js';
import { HttpError } from '../utils/httpError.js';
import {
  getNoPaperFormsWorkspaceSlug, lockNoPaperFormsImport, requireNoPaperFormsWorkspace, type ApplicationImportFilter,
} from './nopaperforms.service.js';
import { noPaperFormsImportQueue } from './queue/nopaperformsImport.queue.js';

const emptyProgress = { pages: 0, fetched: 0, created: 0, updated: 0, unchanged: 0, skipped: 0 };

function importStatus(
  checkpoint: NoPaperFormsImport,
  state: 'queued' | 'running' | 'retrying' | 'completed' | 'failed',
  message?: string,
) {
  const { runId, statusFilter, restarted, pages, fetched, created, updated, unchanged, skipped, completedAt } = checkpoint;
  return {
    runId, statusFilter, state, restarted, pages, fetched, created, updated, unchanged, skipped, message, completedAt,
  };
}

function queueFailure(): never {
  throw new HttpError(503, 'The NoPaperForms import queue is unavailable. Please try again.');
}

export async function getNoPaperFormsImportStatus(workspaceId: number) {
  await requireNoPaperFormsWorkspace(workspaceId);
  const checkpoint = await prisma.noPaperFormsImport.findUnique({ where: { workspaceId } });
  if (!checkpoint) return null;
  if (checkpoint.completedAt) return importStatus(checkpoint, 'completed');
  const job = await noPaperFormsImportQueue.getJob(checkpoint.runId).catch(queueFailure);
  const state = await job?.getState().catch(queueFailure);
  if (state === 'active') return importStatus(checkpoint, 'running');
  if (state === 'delayed') return importStatus(checkpoint, 'retrying');
  if (state === 'waiting' || state === 'prioritized' || state === 'waiting-children') {
    return importStatus(checkpoint, 'queued');
  }
  return importStatus(
    checkpoint,
    'failed',
    state === 'failed' ? job?.failedReason : 'The import was interrupted. Select the same filter to resume.',
  );
}

export async function startNoPaperFormsImport(workspaceId: number, filter: ApplicationImportFilter) {
  await requireNoPaperFormsWorkspace(workspaceId);
  return prisma.$transaction(async (tx) => {
    await lockNoPaperFormsImport(tx, workspaceId);
    const current = await tx.noPaperFormsImport.findUnique({ where: { workspaceId } });
    if (current && !current.completedAt) {
      const job = await noPaperFormsImportQueue.getJob(current.runId).catch(queueFailure);
      const state = await job?.getState().catch(queueFailure);
      if (state === 'active') return importStatus(current, 'running');
      if (state === 'delayed') return importStatus(current, 'retrying');
      if (state === 'waiting' || state === 'prioritized' || state === 'waiting-children') {
        return importStatus(current, 'queued');
      }
      if (current.statusFilter === filter && (!job || state === 'failed')) {
        const checkpoint = current.restarted
          ? await tx.noPaperFormsImport.update({ where: { workspaceId }, data: { restarted: false } })
          : current;
        if (job) {
          await job.retry('failed', { resetAttemptsMade: true, resetAttemptsStarted: true }).catch(queueFailure);
        } else {
          await noPaperFormsImportQueue.add('import', { workspaceId, runId: current.runId, filter }, { jobId: current.runId }).catch(queueFailure);
        }
        return importStatus(checkpoint, 'queued');
      }
    }
    const runId = randomUUID();
    const checkpoint = await tx.noPaperFormsImport.upsert({
      where: { workspaceId },
      create: { workspaceId, runId, statusFilter: filter },
      update: {
        runId, statusFilter: filter, nextToken: null, cursorHashes: [], restarted: false, completedAt: null,
        ...emptyProgress,
      },
    });
    await noPaperFormsImportQueue.add('import', { workspaceId, runId, filter }, { jobId: runId }).catch(queueFailure);
    return importStatus(checkpoint, 'queued');
  }, { timeout: 10_000 });
}

/**
 * Scheduled sync: starts a full import for the configured workspace, or leaves
 * an import that is already queued/running alone. Unchanged applications are
 * skipped by hash, so only new or edited ones are written.
 */
export async function startScheduledNoPaperFormsSync() {
  const slug = getNoPaperFormsWorkspaceSlug();
  if (!slug) return null;
  const workspace = await prisma.workspace.findUnique({ where: { slug }, select: { id: true } });
  if (!workspace) {
    console.warn('[nopaperforms] scheduled sync skipped: workspace not found', { slug });
    return null;
  }
  const status = await startNoPaperFormsImport(workspace.id, 'all');
  console.log('[nopaperforms] scheduled sync', { workspaceId: workspace.id, state: status.state, runId: status.runId });
  return status;
}
