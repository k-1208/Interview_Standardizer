"use client";

import { useEffect, useMemo, useState, type ElementType } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight, CheckCircle2, ClipboardCheck, FileCheck2, MessageSquareText, RefreshCw, Star, Users,
} from "lucide-react";
import { getWorkspaceOverview, type ReviewStatus, type WorkspaceOverview } from "@/api/candidate";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import { StatusLabel } from "@/components/ui/status-label";
import { formatRelativeTime, parseScore, statusConfig } from "@/lib/display";
import { saveApplicantsFilters } from "@/lib/applicantsView";
import { cn } from "@/lib/utils";

type Shortlisted = WorkspaceOverview["shortlistedApplicants"][number];

/** What an interviewer should do next for a shortlisted applicant, least progress first. */
function nextStep(applicant: Shortlisted): { rank: number; label: string; tone: string } {
  if (applicant.status === "completed") return { rank: 5, label: "Interview done", tone: "text-muted-foreground" };
  if (!applicant.activityScore) return { rank: 0, label: "Evaluate ECA / CCA", tone: "text-amber-700 dark:text-amber-300" };
  if (!applicant.questionCount) return { rank: 1, label: "Generate questions", tone: "text-amber-700 dark:text-amber-300" };
  if (applicant.status === "pending") return { rank: 2, label: "Review profile", tone: "text-primary" };
  return { rank: 3, label: "Ready to interview", tone: "text-emerald-700 dark:text-emerald-300" };
}

const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

function Stat({ label, value, hint, icon: Icon, onClick }: {
  label: string; value: number | string; hint: string; icon: ElementType; onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className="group rounded-xl border border-border bg-card p-4 text-left shadow-[var(--shadow-card)] transition-colors enabled:hover:border-primary/40 disabled:cursor-default"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <Icon className="h-4 w-4 text-primary/70" aria-hidden="true" />
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-foreground">{value}</p>
      <p className="mt-1 truncate text-[11px] text-muted-foreground">{hint}</p>
    </button>
  );
}

function Panel({ title, action, children, className }: {
  title: string; action?: React.ReactNode; children: React.ReactNode; className?: string;
}) {
  return (
    <section className={cn("flex min-h-0 flex-col rounded-xl border border-border bg-card shadow-[var(--shadow-card)]", className)}>
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

function ProgressRow({ label, done, total, onClick }: { label: string; done: number; total: number; onClick?: () => void }) {
  const value = percent(done, total);
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className="block w-full rounded-lg px-2 py-2 text-left enabled:hover:bg-accent/60 disabled:cursor-default"
    >
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-foreground">{label}</span>
        <span className="tabular-nums text-muted-foreground">
          <span className="font-semibold text-foreground">{done}</span> / {total}
        </span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${value}%` }} />
      </div>
    </button>
  );
}

export default function DashboardHome() {
  const router = useRouter();
  const { selectedWorkspaceId } = useWorkspace();
  const workspaceId = Number(selectedWorkspaceId);
  const [overview, setOverview] = useState<WorkspaceOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!Number.isFinite(workspaceId) || workspaceId <= 0) return;
    const controller = new AbortController();
    getWorkspaceOverview(workspaceId, controller.signal)
      .then((data) => { setOverview(data); setError(null); })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Could not load the overview");
      });
    return () => controller.abort();
  }, [workspaceId]);

  const queue = useMemo(
    () => (overview?.shortlistedApplicants ?? [])
      .map((applicant) => ({ applicant, step: nextStep(applicant) }))
      .sort((a, b) => a.step.rank - b.step.rank || a.applicant.name.localeCompare(b.applicant.name)),
    [overview],
  );

  const openApplicants = (filters: Record<string, string>) => {
    saveApplicantsFilters(workspaceId, filters);
    router.push("/candidates");
  };

  if (error) {
    return (
      <div className="rounded-xl border border-border bg-card p-6 text-sm text-foreground" role="alert">
        {error}
      </div>
    );
  }
  if (!overview) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => <div key={i} className="h-[104px] animate-pulse rounded-xl bg-muted" />)}
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="h-64 animate-pulse rounded-xl bg-muted lg:col-span-2" />
          <div className="h-64 animate-pulse rounded-xl bg-muted" />
        </div>
      </div>
    );
  }

  const { totals, statusCounts, shortlist, recentApplicants, lastSync } = overview;
  const statusTotal = Object.values(statusCounts).reduce((sum, count) => sum + count, 0);

  return (
    <div className="space-y-4 fade-in">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">UG admissions overview</h1>
          <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground">
            {lastSync ? (
              <>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Applications last synced {formatRelativeTime(lastSync.completedAt)}
                {lastSync.created ? ` · ${lastSync.created} new` : ""}
              </>
            ) : "Where every applicant is in the interview process."}
          </p>
        </div>
        <Link
          href="/candidates"
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Open applicants <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Applicants" value={totals.total} hint="All applications received" icon={Users} onClick={() => openApplicants({})} />
        <Stat
          label="Completed"
          value={totals.applicationsCompleted}
          hint={`${percent(totals.applicationsCompleted, totals.total)}% of applications`}
          icon={FileCheck2}
          onClick={() => openApplicants({ applicationFilter: "completed" })}
        />
        <Stat label="Shortlisted" value={totals.shortlisted} hint="Selected for interview" icon={Star} onClick={() => openApplicants({ shortlistFilter: "shortlisted" })} />
        <Stat label="ECA / CCA scored" value={totals.scored} hint="Rubric scores saved" icon={ClipboardCheck} />
        <Stat
          label="Questions ready"
          value={totals.withQuestions}
          hint="Applicants with questions"
          icon={MessageSquareText}
          onClick={() => openApplicants({ questionsFilter: "generated" })}
        />
        <Stat
          label="Interviews done"
          value={statusCounts.completed}
          hint={`${statusCounts.interviewing} scheduled`}
          icon={CheckCircle2}
          onClick={() => openApplicants({ statusFilter: "completed" })}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel
          title="Shortlisted applicants: interview readiness"
          className="lg:col-span-2"
          action={<span className="text-xs text-muted-foreground">{shortlist.total} shortlisted</span>}
        >
          <div className="flex flex-1 flex-col justify-around gap-1 p-2">
            <ProgressRow label="ECA / CCA scored" done={shortlist.scored} total={shortlist.total} />
            <ProgressRow
              label="Interview questions ready"
              done={shortlist.withQuestions}
              total={shortlist.total}
              onClick={() => openApplicants({ shortlistFilter: "shortlisted", questionsFilter: "not_generated" })}
            />
            <ProgressRow
              label="Reviewed"
              done={shortlist.reviewed}
              total={shortlist.total}
              onClick={() => openApplicants({ shortlistFilter: "shortlisted", statusFilter: "pending" })}
            />
            <ProgressRow label="Interview done" done={shortlist.interviewDone} total={shortlist.total} />
          </div>
        </Panel>

        <Panel title="Review status" action={<span className="text-xs text-muted-foreground">All applicants</span>}>
          <div className="space-y-3 p-4">
            <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              {(Object.keys(statusConfig) as ReviewStatus[]).map((status) => (
                <div key={status} className={statusConfig[status].dotClass} style={{ width: `${percent(statusCounts[status], statusTotal)}%` }} />
              ))}
            </div>
            <ul className="space-y-0.5">
              {(Object.keys(statusConfig) as ReviewStatus[]).map((status) => (
                <li key={status}>
                  <button
                    type="button"
                    onClick={() => openApplicants({ statusFilter: status })}
                    className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left hover:bg-accent/60"
                  >
                    <StatusLabel status={status} />
                    <span className="text-sm font-semibold tabular-nums text-foreground">{statusCounts[status]}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel
          title="Shortlisted applicants: next step"
          className="lg:col-span-2"
          action={(
            <button
              type="button"
              onClick={() => openApplicants({ shortlistFilter: "shortlisted" })}
              className="text-xs font-medium text-primary hover:underline"
            >
              View all in Applicants
            </button>
          )}
        >
          {queue.length ? (
            <div className="max-h-[440px] overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 bg-card text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="px-4 py-2 font-medium">Applicant</th>
                    <th className="px-2 py-2 font-medium">Class 12</th>
                    <th className="px-2 py-2 font-medium">ECA / CCA</th>
                    <th className="px-2 py-2 font-medium">Status</th>
                    <th className="px-4 py-2 font-medium">Next step</th>
                  </tr>
                </thead>
                <tbody>
                  {queue.map(({ applicant, step }) => (
                    <tr
                      key={applicant.id}
                      onClick={() => router.push(`/candidate/${applicant.id}`)}
                      className="cursor-pointer border-b border-border/60 last:border-0 hover:bg-accent/40"
                    >
                      <td className="px-4 py-2.5">
                        <Link href={`/candidate/${applicant.id}`} className="font-medium text-foreground hover:underline" onClick={(e) => e.stopPropagation()}>
                          {applicant.name}
                        </Link>
                        <p className="text-xs text-muted-foreground">{applicant.applicationNumber ?? "—"}</p>
                      </td>
                      <td className="px-2 py-2.5 tabular-nums">
                        {parseScore(applicant.grade12) !== null ? `${parseScore(applicant.grade12)}%` : <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="px-2 py-2.5 tabular-nums">
                        {applicant.activityScore
                          ? <>{applicant.activityScore.score}<span className="text-xs text-muted-foreground">/{applicant.activityScore.maximum}</span></>
                          : <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="px-2 py-2.5"><StatusLabel status={applicant.status} /></td>
                      <td className={cn("px-4 py-2.5 text-[13px] font-medium", step.tone)}>
                        {step.rank === 1 ? (
                          <Link href={`/candidate/${applicant.id}/questions`} className="hover:underline" onClick={(e) => e.stopPropagation()}>
                            {step.label} →
                          </Link>
                        ) : step.label}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="p-4 text-sm text-muted-foreground">No shortlisted applicants yet.</p>
          )}
        </Panel>

        <Panel title="Recently updated">
          <ul className="divide-y divide-border/60">
            {recentApplicants.map((applicant) => (
              <li key={applicant.id}>
                <Link href={`/candidate/${applicant.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-accent/40">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {applicant.name}
                      {applicant.shortlisted ? <Star className="ml-1 inline h-3 w-3 fill-amber-400 text-amber-400" aria-label="Shortlisted" /> : null}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {applicant.applicationNumber ?? "—"} · {formatRelativeTime(applicant.updatedAt)}
                    </span>
                  </span>
                  <StatusLabel status={applicant.status} className="shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
