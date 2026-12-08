import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { NoPaperFormsImport, Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../utils/prismaClient.js';
import { HttpError } from '../utils/httpError.js';
import {
  applicationFields,
  getNoPaperFormsParagraphReferences,
  parseNoPaperFormsApplication,
} from '../utils/nopaperformsApplication.js';
import { buildParsedCandidateData } from '../utils/parsedCandidate.js';

export type ApplicationImportFilter = 'all' | 'completed' | 'pending';

const PAGE_SIZE = 100;
const PARAGRAPH_BATCH_SIZE = 10;
const SUPPORTED_FORM_ID = 18810;
const API_URL = 'https://api.nopaperforms.io/application/v1/';
const statusFilter = { completed: 'Complete', pending: 'Incomplete' } as const;

function getConfig() {
  const accessKey = process.env.NOPAPERFORMS_ACCESS_KEY?.trim();
  const secretKey = process.env.NOPAPERFORMS_SECRET_KEY?.trim();
  const workspaceSlug = process.env.NOPAPERFORMS_WORKSPACE_SLUG?.trim();
  const formId = Number(process.env.NOPAPERFORMS_FORM_ID ?? SUPPORTED_FORM_ID);
  // Each form has its own field IDs. Only import from the mapped form.
  return accessKey && secretKey && workspaceSlug && formId === SUPPORTED_FORM_ID
    ? { accessKey, secretKey, workspaceSlug, formId }
    : null;
}

export function getNoPaperFormsWorkspaceSlug(): string | null {
  return getConfig()?.workspaceSlug ?? null;
}

export function canImportNoPaperForms(workspaceSlug: string): boolean {
  return getConfig()?.workspaceSlug === workspaceSlug;
}

function asObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

type Config = NonNullable<ReturnType<typeof getConfig>>;

export class NoPaperFormsReadError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryable: boolean,
    readonly retryAfterMs = 0,
  ) {
    super(message);
  }
}

function readRetryAfter(header: string | null) {
  if (!header) return 0;
  if (/^\d+$/.test(header)) return Number(header) * 1_000;
  return Math.max(0, Date.parse(header) - Date.now()) || 0;
}

export async function requireNoPaperFormsWorkspace(workspaceId: number) {
  const config = getConfig();
  if (!config) throw new HttpError(503, 'NoPaperForms import is not configured.');
  const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { slug: true } });
  if (workspace?.slug !== config.workspaceSlug) {
    throw new HttpError(403, 'NoPaperForms import is disabled for this workspace.');
  }
  return config;
}

export async function lockNoPaperFormsImport(tx: Prisma.TransactionClient, workspaceId: number) {
  await tx.$queryRaw`
    SELECT 1::int AS locked FROM pg_advisory_xact_lock(${SUPPORTED_FORM_ID}::integer, ${workspaceId}::integer)
  `;
}

function createNoPaperFormsReader(config: Config, signal: AbortSignal) {
  const configuredInterval = Number(process.env.NOPAPERFORMS_REQUEST_INTERVAL_MS);
  const interval = Number.isSafeInteger(configuredInterval) && configuredInterval > 0 ? configuredInterval : 1_000;
  let nextRequestAt = Date.now() + interval;
  return async (operation: 'list' | 'getParagraphDetails', body: Record<string, unknown>) => {
    for (let attempt = 0; ; attempt += 1) {
      await delay(Math.max(0, nextRequestAt - Date.now()), undefined, { signal });
      nextRequestAt = Date.now() + interval;
      try {
        return await readNoPaperForms(config, operation, body, signal);
      } catch (error) {
        if (!(error instanceof NoPaperFormsReadError) || !error.retryable || attempt >= 3 || error.retryAfterMs > 15_000) {
          throw error;
        }
        const backoff = 1_000 * 2 ** attempt + Math.floor(Math.random() * 500);
        nextRequestAt = Math.max(nextRequestAt, Date.now() + Math.max(backoff, error.retryAfterMs));
      }
    }
  };
}

type ReadNoPaperForms = ReturnType<typeof createNoPaperFormsReader>;

async function readNoPaperForms(
  config: Config,
  operation: 'list' | 'getParagraphDetails',
  body: Record<string, unknown>,
  signal: AbortSignal,
) {
  let response: Response;
  try {
    response = await fetch(new URL(operation, API_URL), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'access-key': config.accessKey,
        'secret-key': config.secretKey,
      },
      body: JSON.stringify({ ...body, form_id: config.formId }),
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
    });
  } catch {
    signal.throwIfAborted();
    throw new NoPaperFormsReadError('NoPaperForms could not be reached.', 0, true);
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    const status = response.status;
    const retryable = status === 429 || status === 408 || status >= 500;
    const message = status === 429 ? 'NoPaperForms rate limited the import.' : `NoPaperForms rejected a read (HTTP ${status}).`;
    throw new NoPaperFormsReadError(message, status, retryable, readRetryAfter(response.headers.get('Retry-After')));
  }
  const payload = asObject(await response.json().catch(() => undefined));
  signal.throwIfAborted();
  if (!payload) {
    throw new NoPaperFormsReadError('NoPaperForms returned an unreadable response.', 0, true);
  }
  const data = asObject(payload.data);
  if (payload.status !== true || !Array.isArray(data?.list)) {
    const code = typeof payload.code === 'number' ? payload.code : 0;
    throw new NoPaperFormsReadError('NoPaperForms rejected the read or returned an unexpected response.', code, code === 429 || code === 408 || code >= 500, readRetryAfter(response.headers.get('Retry-After')));
  }
  return { list: data.list as unknown[], pagination: asObject(data.pagination) };
}

async function fetchPage(read: ReadNoPaperForms, filter: ApplicationImportFilter, token: string | null) {
  const { list, pagination } = await read('list', {
    page_size: PAGE_SIZE,
    fields: applicationFields,
    sorting: { sort_order: 'asc', sort_by: 'form_start_date' },
    ...(token ? { page_token: token } : {}),
    ...(filter === 'all' ? {} : {
      condition: 'AND',
      filter: [{ field: 'form_status', operator: 'equals', value: [statusFilter[filter]] }],
    }),
  });
  if (list.length > PAGE_SIZE) {
    throw new NoPaperFormsReadError('NoPaperForms returned more applications than requested.', 0, false);
  }
  const nextToken = pagination?.next_page_token;
  if (nextToken != null && typeof nextToken !== 'string') {
    throw new NoPaperFormsReadError('NoPaperForms returned an invalid page token.', 0, false);
  }
  return { records: list, nextToken: nextToken || null };
}

const rowHash = (row: Record<string, unknown>) => createHash('sha256').update(JSON.stringify(row)).digest('hex');

/**
 * Submitted applications can't be edited by applicants, so if the raw row
 * (which includes the written-answer reference ids) is identical to last
 * sync, nothing about the application has changed. Those rows are dropped
 * before their written answers are downloaded, which is most of a sync's
 * NoPaperForms requests. Pending applications are always re-read.
 */
async function dropUnchangedSubmittedRows(
  workspaceId: number,
  formId: number,
  records: unknown[],
  filter: ApplicationImportFilter,
) {
  const rows = records.map(asObject).filter((row) => row !== undefined)
    .map((row) => ({ row, leadId: String(row.lead_id ?? '').trim(), hash: rowHash(row) }));
  if (filter === 'pending') return { rows, unchangedRows: 0 };
  const existing = await prisma.candidate.findMany({
    where: { workspaceId, nopaperformsFormId: formId, nopaperformsLeadId: { in: rows.map(({ leadId }) => leadId).filter(Boolean) } },
    select: { nopaperformsLeadId: true, nopaperformsRowHash: true, applicationStatus: true, isDeleted: true },
  });
  const unchanged = new Set(existing
    .filter((candidate) => !candidate.isDeleted && candidate.applicationStatus === 'completed' && candidate.nopaperformsRowHash)
    .map((candidate) => `${candidate.nopaperformsLeadId}:${candidate.nopaperformsRowHash}`));
  const kept = rows.filter(({ row, leadId, hash }) =>
    !(String(row.form_status ?? '').trim().toLowerCase() === 'complete' && unchanged.has(`${leadId}:${hash}`)));
  return { rows: kept, unchangedRows: rows.length - kept.length };
}

async function fetchApplications(
  read: ReadNoPaperForms,
  entries: Awaited<ReturnType<typeof dropUnchangedSubmittedRows>>['rows'],
  filter: ApplicationImportFilter,
) {
  const rows = entries.map(({ row }) => row);
  const rowHashes = new Map(entries.map(({ row, hash }) => [row, hash]));
  const references = [...new Set(rows.flatMap(getNoPaperFormsParagraphReferences))];
  const paragraphs = new Map<string, string>();
  for (let index = 0; index < references.length; index += PARAGRAPH_BATCH_SIZE) {
    const ids = references.slice(index, index + PARAGRAPH_BATCH_SIZE);
    const { list } = await read('getParagraphDetails', { paragraph_id: ids });
    for (const record of list) {
      const paragraph = asObject(record);
      if (typeof paragraph?.id === 'string' && typeof paragraph.value === 'string') {
        paragraphs.set(paragraph.id, paragraph.value);
      }
    }
    if (ids.some((id) => !paragraphs.has(id))) {
      throw new NoPaperFormsReadError('NoPaperForms did not return all requested written responses.', 0, true);
    }
  }
  const applications = new Map<string, NonNullable<ReturnType<typeof parseNoPaperFormsApplication>> & { rowHash: string }>();
  for (const row of rows) {
    const parsed = parseNoPaperFormsApplication(row, paragraphs);
    if (parsed && (filter === 'all' || parsed.applicationStatus === filter)) {
      applications.set(parsed.leadId, { ...parsed, rowHash: rowHashes.get(row)! });
    }
  }
  return applications;
}

async function savePage(
  checkpoint: NoPaperFormsImport,
  formId: number,
  fetched: number,
  nextToken: string | null,
  nextHash: string | null,
  applications: Awaited<ReturnType<typeof fetchApplications>>,
  unchangedRows: number,
  signal: AbortSignal,
) {
  const { workspaceId } = checkpoint;
  return prisma.$transaction(async (tx) => {
    await lockNoPaperFormsImport(tx, workspaceId);
    const current = await tx.noPaperFormsImport.findUnique({ where: { workspaceId } });
    if (!matchesCheckpoint(current, checkpoint)) return;
    signal.throwIfAborted();

    const result = { created: 0, updated: 0, unchanged: unchangedRows, skipped: fetched - unchangedRows - applications.size };
    const existingCandidates = await tx.candidate.findMany({
      where: { workspaceId, nopaperformsFormId: formId, nopaperformsLeadId: { in: [...applications.keys()] } },
      select: {
        id: true, nopaperformsLeadId: true, isDeleted: true, nopaperformsHash: true, nopaperformsRowHash: true, shortlisted: true,
      },
    });
    const existingByLead = new Map(existingCandidates.map((candidate) => [candidate.nopaperformsLeadId, candidate]));
    for (const { leadId, applicationStatus, shortlisted, rowHash: nopaperformsRowHash, parsed, identity } of applications.values()) {
      const source = { workspaceId, nopaperformsFormId: formId, nopaperformsLeadId: leadId };
      const hash = createHash('sha256').update(JSON.stringify({ applicationStatus, parsed })).digest('hex');
      const existing = existingByLead.get(leadId);
      if (existing?.isDeleted) {
        result.skipped += 1;
        continue;
      }
      // Shortlisting is kept out of the hash so a change to it alone doesn't
      // rewrite the application (and clear its AI summary).
      if (existing?.nopaperformsHash === hash) {
        if (existing.shortlisted !== shortlisted || existing.nopaperformsRowHash !== nopaperformsRowHash) {
          await tx.candidate.update({
            where: { id: existing.id }, data: { shortlisted, nopaperformsRowHash }, select: { id: true },
          });
        }
        result[existing.shortlisted === shortlisted ? 'unchanged' : 'updated'] += 1;
        continue;
      }
      const candidate = buildParsedCandidateData(parsed, identity);
      const sourceData = { applicationStatus, shortlisted, nopaperformsHash: hash, nopaperformsRowHash };
      if (!existing) {
        await tx.candidate.create({ data: { ...candidate, ...source, ...sourceData }, select: { id: true } });
        result.created += 1;
        continue;
      }
      const { essays, parsedFields, academicRecords, competitiveExams, ...fields } = candidate;
      // Refresh only source-backed fields and preserve the interview workflow.
      await tx.candidate.update({
        where: { id: existing.id },
        data: {
          ...sourceData,
          aiSummary: null,
          aiSummaryClaimUntil: null,
          name: fields.name, email: fields.email, board: fields.board,
          grade10: fields.grade10, grade12: fields.grade12,
          activities: fields.activities, achievements: fields.achievements, skills: fields.skills,
          essays: { deleteMany: {}, ...essays },
          parsedFields: { deleteMany: {}, ...parsedFields },
          academicRecords: { deleteMany: {}, ...academicRecords },
          competitiveExams: { deleteMany: {}, ...competitiveExams },
        },
        select: { id: true },
      });
      result.updated += 1;
    }
    signal.throwIfAborted();
    await tx.noPaperFormsImport.update({
      where: { workspaceId },
      data: {
        nextToken,
        ...(nextHash ? { cursorHashes: { push: nextHash } } : { completedAt: new Date() }),
        pages: { increment: 1 },
        fetched: { increment: fetched },
        created: { increment: result.created },
        updated: { increment: result.updated },
        unchanged: { increment: result.unchanged },
        skipped: { increment: result.skipped },
      },
    });
  }, { timeout: 30_000 });
}

function matchesCheckpoint(current: NoPaperFormsImport | null, checkpoint: NoPaperFormsImport) {
  return current?.runId === checkpoint.runId && !current.completedAt
    && current.pages === checkpoint.pages && current.nextToken === checkpoint.nextToken
    && current.restarted === checkpoint.restarted;
}

export async function runNoPaperFormsImport(
  workspaceId: number,
  runId: string,
  filter: ApplicationImportFilter,
  signal: AbortSignal,
) {
  const config = await requireNoPaperFormsWorkspace(workspaceId);
  const read = createNoPaperFormsReader(config, signal);
  // The enqueue transaction can publish the job before its checkpoint commits.
  await prisma.$transaction((tx) => lockNoPaperFormsImport(tx, workspaceId));
  for (;;) {
    signal.throwIfAborted();
    const checkpoint = await prisma.noPaperFormsImport.findUnique({ where: { workspaceId } });
    if (checkpoint?.runId !== runId || checkpoint.completedAt) return;
    const page = await fetchPage(read, filter, checkpoint.nextToken).catch(async (error: unknown) => {
      if (!checkpoint.nextToken || checkpoint.restarted || !(error instanceof NoPaperFormsReadError)
        || ![400, 410, 422].includes(error.status)) throw error;
      // A saved cursor can expire. Replay once from the first page using the same upsert keys.
      await prisma.$transaction(async (tx) => {
        await lockNoPaperFormsImport(tx, workspaceId);
        const current = await tx.noPaperFormsImport.findUnique({ where: { workspaceId } });
        if (matchesCheckpoint(current, checkpoint)) {
          await tx.noPaperFormsImport.update({
            where: { workspaceId }, data: { nextToken: null, cursorHashes: [], restarted: true },
          });
        }
      });
      return null;
    });
    if (!page) continue;
    const nextHash = page.nextToken ? createHash('sha256').update(page.nextToken).digest('hex') : null;
    if (nextHash && checkpoint.cursorHashes.includes(nextHash)) {
      throw new NoPaperFormsReadError('NoPaperForms returned a repeated page token.', 0, false);
    }
    const { rows, unchangedRows } = await dropUnchangedSubmittedRows(workspaceId, config.formId, page.records, filter);
    const applications = await fetchApplications(read, rows, filter);
    await savePage(
      checkpoint, config.formId, page.records.length, page.nextToken, nextHash, applications, unchangedRows, signal,
    );
  }
}
