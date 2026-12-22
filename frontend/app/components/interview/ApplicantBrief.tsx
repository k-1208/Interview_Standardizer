"use client";

import Link from "next/link";
import { StatusPicker } from "@/components/ui/status-picker";
import { ArrowUpRight, Award, GraduationCap, Sparkles } from "lucide-react";
import type { CandidateDetailResponse } from "@/api/candidate";
import { parseScore } from "@/lib/display";

type Candidate = CandidateDetailResponse["candidate"];

const APPLICATION_NUMBER_FIELD = "Application number";

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-muted/60 px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums leading-tight text-foreground">
        {value}
        {sub ? <span className="text-xs font-medium text-muted-foreground">{sub}</span> : null}
      </p>
    </div>
  );
}

/** Who the interviewer is talking to, in one glance: scores, strongest achievements, AI summary. */
export function ApplicantBrief({ candidate }: { candidate: Candidate }) {
  const applicationNumber = candidate.parsedFields?.find((field) => field.field === APPLICATION_NUMBER_FIELD)?.value;
  const class12 = parseScore(
    candidate.academicRecords?.find((record) => record.standard === "12th")?.obtainedPercentageOrCgpa || candidate.grade12
  );
  const rubric = candidate.aiSummary?.activityRubric;
  const highlights = rubric
    ? [
        { label: "ECA", rating: rubric.eca.ratings[0] },
        { label: "CCA", rating: rubric.cca.ratings[0] },
      ].filter((item) => item.rating)
    : [];
  const summary = candidate.aiSummary?.summary || candidate.summary;

  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)]">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-primary">Interviewing</p>
          <h2 className="truncate text-base font-semibold text-foreground">{candidate.name}</h2>
          <p className="truncate text-xs text-muted-foreground">
            {[applicationNumber, candidate.board].filter(Boolean).join(" · ") || candidate.email}
          </p>
        </div>
        <Link
          href={`/candidate/${candidate.id}`}
          className="inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-1 text-xs font-medium text-primary hover:bg-accent"
        >
          Profile <ArrowUpRight className="h-3 w-3" />
        </Link>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <StatusPicker candidateId={candidate.id} workspaceId={candidate.workspaceId} status={candidate.status} canEdit={candidate.canEdit} />
      {candidate.shortlisted ? (
        <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30">
          Shortlisted
        </span>
      ) : null}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <Stat label="Class 12" value={class12 === null ? "—" : `${class12}`} sub={class12 === null ? undefined : "%"} />
        <Stat label="ECA" value={rubric ? `${rubric.eca.score}` : "—"} sub={rubric ? `/${rubric.eca.maximum}` : undefined} />
        <Stat label="CCA" value={rubric ? `${rubric.cca.score}` : "—"} sub={rubric ? `/${rubric.cca.maximum}` : undefined} />
      </div>

      {highlights.length ? (
        <div className="mt-3">
          <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            <Award className="h-3.5 w-3.5" /> Strongest achievements
          </p>
          <ul className="space-y-1.5">
            {highlights.map(({ label, rating }) => (
              <li key={label} className="flex gap-2 text-sm leading-snug text-foreground/90">
                <span className="mt-0.5 inline-flex h-5 shrink-0 items-center rounded-md bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">
                  {label} {rating!.score}
                </span>
                <span>{rating!.title}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
          <GraduationCap className="h-3.5 w-3.5" /> ECA / CCA not evaluated yet (use Evaluate score on the profile).
        </p>
      )}

      {summary ? (
        <div className="mt-3 border-t border-border pt-3">
          <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            <Sparkles className="h-3.5 w-3.5" /> AI summary
          </p>
          <p className="line-clamp-5 text-xs leading-relaxed text-foreground/80">{summary}</p>
        </div>
      ) : null}
    </section>
  );
}
