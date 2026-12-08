/**
 * Starts a NoPaperForms applicant sync for the configured workspace
 * (NOPAPERFORMS_WORKSPACE_SLUG). The import itself runs on the worker.
 *
 *   node dist/src/scripts/syncApplicants.js                 (inside the backend container)
 *   node dist/src/scripts/syncApplicants.js --if-never-synced
 *   node dist/src/scripts/syncApplicants.js --status
 *
 * --if-never-synced only starts a sync when the workspace has none yet, so
 * ./run.sh can call it on every start. --status prints the schedule and the
 * last sync without starting anything. Safe to repeat: a sync that is already
 * queued or running is left alone.
 */
import { prisma } from '../utils/prismaClient.js';
import { getNoPaperFormsWorkspaceSlug } from '../service/nopaperforms.service.js';
import { startScheduledNoPaperFormsSync } from '../service/nopaperformsImport.service.js';
import { noPaperFormsImportQueue } from '../service/queue/nopaperformsImport.queue.js';

const args = new Set(process.argv.slice(2));

async function main() {
  const slug = getNoPaperFormsWorkspaceSlug();
  if (!slug) {
    console.log('Applicant sync is off (set the NOPAPERFORMS_* keys to enable it).');
    return;
  }
  const workspace = await prisma.workspace.findUnique({ where: { slug }, select: { id: true } });
  if (!workspace) {
    console.log(`Applicant sync skipped: workspace "${slug}" does not exist yet.`);
    return;
  }
  const last = await prisma.noPaperFormsImport.findUnique({
    where: { workspaceId: workspace.id },
    select: { completedAt: true, fetched: true, created: true, updated: true },
  });

  if (args.has('--status')) {
    const schedulers = await noPaperFormsImportQueue.getJobSchedulers();
    const pattern = schedulers.find((scheduler) => scheduler.key === 'nopaperforms-sync')?.pattern;
    console.log(`Schedule   : ${pattern ? `${pattern} (worker)` : 'not registered yet (the worker registers it on start)'}`);
    console.log(last?.completedAt
      ? `Last sync  : ${last.completedAt.toISOString()} (${last.fetched} read, ${last.created} added, ${last.updated} updated)`
      : `Last sync  : ${last ? 'in progress or interrupted' : 'never'}`);
    return;
  }
  if (args.has('--if-never-synced') && last) {
    console.log('Applicants already synced before; the schedule keeps them up to date.');
    return;
  }
  const status = await startScheduledNoPaperFormsSync();
  console.log(status
    ? `Applicant sync ${status.state} (run ${status.runId}). It continues on the worker; watch with ./run.sh logs worker.`
    : 'Applicant sync could not start.');
}

main()
  .catch((error) => {
    console.error('Applicant sync failed to start:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.allSettled([noPaperFormsImportQueue.close(), prisma.$disconnect()]);
  });
