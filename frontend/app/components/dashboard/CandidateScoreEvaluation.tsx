"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ClipboardCheck, ListChecks, LoaderCircle, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { requestActivitySummaries, requestCandidateAiSummary, type ActivitySummaries, type CandidateAiSummary } from "@/api/candidate";

type Rubric = NonNullable<CandidateAiSummary["activityRubric"]>;
type EvaluationState =
  | { status: "idle" | "loading" | "unavailable" }
  | { status: "ready"; rubric: Rubric }
  | { status: "error"; message: string };
type SummariesState =
  | { status: "loading"; summaries?: ActivitySummaries }
  | { status: "ready"; summaries: ActivitySummaries }
  | { status: "error"; message: string; summaries?: ActivitySummaries };

const sourceLabels: Record<string, string> = {
  activity: "Activity",
  achievement: "Achievement",
  "written-response": "Written response",
  "technical-background": "Technical background",
  exam: "Exam record",
};

function sourceLabel(sourceId: string) {
  const kind = sourceId.replace(/-\d+(?:\.\d+)?$/, "");
  return sourceLabels[kind] ?? "Application record";
}

type Domain = Rubric["eca"];

const domainNames = { ECA: "Extracurricular (ECA)", CCA: "Co-curricular (CCA)" } as const;

/** Achievements grouped by tier, strongest tier first. */
export function groupByTier(domain: Domain) {
  const tiers = new Map<number, Domain["ratings"]>();
  for (const rating of domain.ratings) tiers.set(rating.score, [...(tiers.get(rating.score) ?? []), rating]);
  return [...tiers.entries()].sort(([left], [right]) => right - left);
}

function EvaluationSummary({ label, text, className }: { label: string; text: string; className: string }) {
  return (
    <section aria-label={label} className={`px-4 py-3 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">{label}</h4>
        <CopyButton text={text} label={`Copy ${label}`} className="-my-1 -mr-1" />
      </div>
      <p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed text-foreground/85">{text}</p>
    </section>
  );
}

function ScoreTile({ label, score, maximum, emphasis = false }: { label: string; score: number; maximum: number; emphasis?: boolean }) {
  return (
    <div className={`rounded-xl p-3 ${emphasis ? "bg-primary text-primary-foreground" : "bg-muted"}`}>
      <p className={`text-xs font-medium ${emphasis ? "text-background/70" : "text-muted-foreground"}`}>{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">
        {score}
        <span className={`text-sm font-medium ${emphasis ? "text-background/60" : "text-muted-foreground"}`}>/{maximum}</span>
      </p>
    </div>
  );
}

function DomainDetails({ label, domain, summary }: { label: "ECA" | "CCA"; domain: Domain; summary?: string }) {
  const tiers = groupByTier(domain);
  return (
    <section className="rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h3 className="text-sm font-semibold">{domainNames[label]}</h3>
        <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm font-semibold tabular-nums">
          {domain.score}/{domain.maximum}
        </span>
      </div>
      {summary && <EvaluationSummary label={`${label} summary`} text={summary} className="border-b border-border" />}
      {tiers.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">No achievements in the application meet a {label} tier.</p>
      ) : (
        <div className="divide-y divide-border">
          {tiers.map(([tier, ratings], index) => (
            <div key={tier} className="px-4 py-3">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {label} tier {tier} · {ratings.length} {ratings.length === 1 ? "achievement" : "achievements"}
                </h4>
                {index === 0 ? (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30">
                    Counts toward score
                  </span>
                ) : null}
              </div>
              <ul className="space-y-2">
                {ratings.map((rating, ratingIndex) => (
                  <li key={`${rating.criterionId}:${ratingIndex}`} className="rounded-lg bg-muted/50 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-medium leading-snug">{rating.title}</p>
                      <CopyButton
                        text={`${label} tier ${tier}: ${rating.title}\nCriterion: ${rating.criterion}`}
                        label={`Copy ${label} achievement`}
                        className="-my-1 -mr-1"
                      />
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Criterion: {rating.criterion}</p>
                    <details className="group mt-2">
                      <summary className="cursor-pointer select-none text-xs font-medium text-primary hover:underline">
                        Why this tier
                      </summary>
                      <div className="mt-2 space-y-2">
                        <p className="text-sm leading-relaxed text-foreground/85">{rating.rationale}</p>
                        {rating.evidence.map(({ sourceId, quote }) => (
                          <figure key={`${sourceId}:${quote}`} className="rounded-md border border-border bg-card p-2.5">
                            <figcaption className="mb-1 text-[11px] font-medium text-muted-foreground">{sourceLabel(sourceId)}</figcaption>
                            <blockquote className="whitespace-pre-wrap break-words text-sm leading-relaxed">“{quote}”</blockquote>
                          </figure>
                        ))}
                        {rating.footnotes.map((note) => (
                          <p key={note} className="text-xs leading-relaxed text-muted-foreground">Rubric note: {note}</p>
                        ))}
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function RubricDetails({ rubric, candidateId, workspaceId }: { rubric: Rubric; candidateId: number; workspaceId: number }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<SummariesState>({ status: "loading" });
  const { summaries } = state;

  useEffect(() => {
    const controller = new AbortController();
    requestActivitySummaries(candidateId, workspaceId, controller.signal, attempt > 0)
      .then((summaries) => {
        if (!controller.signal.aborted) setState({ status: "ready", summaries });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setState((current) => ({
            status: "error",
            summaries: current.summaries,
            message: error instanceof Error ? error.message : "Could not generate activity summaries.",
          }));
        }
      });
    return () => controller.abort();
  }, [attempt, candidateId, workspaceId]);

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          disabled={state.status === "loading"}
          onClick={() => {
            setState((current) => ({ status: "loading", summaries: current.summaries }));
            setAttempt((current) => current + 1);
          }}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Regenerate summaries
        </Button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <ScoreTile label="Total" score={rubric.total.score} maximum={rubric.total.maximum} emphasis />
        <ScoreTile label="ECA" score={rubric.eca.score} maximum={rubric.eca.maximum} />
        <ScoreTile label="CCA" score={rubric.cca.score} maximum={rubric.cca.maximum} />
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Each domain scores the highest tier reached. Every other qualifying achievement is listed under its tier for
        reference. This is an AI assessment for reviewers to verify.
      </p>
      {state.status === "loading" && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
          Generating ECA, CCA and leadership summaries…
        </p>
      )}
      {state.status === "error" && (
        <p role="alert" className="text-sm">{state.message}</p>
      )}
      <DomainDetails label="ECA" domain={rubric.eca} summary={summaries?.eca} />
      <DomainDetails label="CCA" domain={rubric.cca} summary={summaries?.cca} />
      {summaries && (
        <EvaluationSummary label="Leadership summary" text={summaries.leadership} className="rounded-xl border border-border bg-card" />
      )}
      {rubric.reviewNotes.length ? (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-500/30 dark:bg-amber-500/10">
          <h3 className="mb-2 text-sm font-semibold text-amber-900 dark:text-amber-300">For the reviewer to check</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-amber-900/80 dark:text-amber-200/80">
            {rubric.reviewNotes.map((note, index) => <li key={`${index}:${note}`}>{note}</li>)}
          </ul>
        </section>
      ) : null}
      <p className="text-xs text-muted-foreground">
        Low Opportunity adjustment · {rubric.lowOpportunityBonus === null ? "Not applied: awaiting a verified classification for the +2" : `+${rubric.lowOpportunityBonus}`}
      </p>
    </div>
  );
}

export default function CandidateScoreEvaluation({
  candidateId, workspaceId, candidateName, savedRubric, onSummary,
}: {
  candidateId: number;
  workspaceId: number;
  candidateName: string;
  savedRubric: Rubric | undefined;
  onSummary: (candidateId: number, workspaceId: number, summary: CandidateAiSummary) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const [hasOpened, setHasOpened] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<EvaluationState>({ status: "idle" });

  function evaluate() {
    setState({ status: "loading" });
    setAttempt((current) => current + 1);
  }

  function openPanel() {
    dialog.current?.showModal();
    setHasOpened(true);
    if (!savedRubric && state.status === "idle") evaluate();
  }

  useEffect(() => {
    if (!attempt) return;
    const controller = new AbortController();
    const pollUntil = Date.now() + 5 * 60_000;
    let timer: number | undefined;
    const loadScore = async (enqueue: boolean) => {
      try {
        const result = await requestCandidateAiSummary(candidateId, workspaceId, enqueue, controller.signal);
        if (controller.signal.aborted) return;
        if (result.state === "pending" && Date.now() < pollUntil) {
          timer = window.setTimeout(() => void loadScore(false), 3_000);
        } else if (result.state === "pending") {
          setState({ status: "error", message: "The evaluation is still queued or running. Try again to check its status." });
        } else if (result.state === "failed") {
          setState({ status: "error", message: result.message });
        } else if (result.state === "idle") {
          setState({ status: "error", message: "This evaluation is no longer available. Try again to evaluate the current profile." });
        } else if (result.state === "ready" && result.summary.activityRubric) {
          setState({ status: "ready", rubric: result.summary.activityRubric });
          onSummary(candidateId, workspaceId, result.summary);
        } else {
          setState({ status: "unavailable" });
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setState({ status: "error", message: error instanceof Error ? error.message : "Could not evaluate this profile." });
        }
      }
    };
    void loadScore(true);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [attempt, candidateId, workspaceId, onSummary]);

  const rubric = savedRubric ?? (state.status === "ready" ? state.rubric : undefined);
  return (
    <>
      <Button variant="outline" onClick={openPanel} aria-haspopup="dialog" className="gap-1.5">
        {rubric ? (
          <><ListChecks className="h-4 w-4" aria-hidden="true" /> Check ECA / CCA</>
        ) : (
          <><ClipboardCheck className="h-4 w-4" aria-hidden="true" /> Evaluate score</>
        )}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-dvh w-full max-w-2xl xl:max-w-3xl overflow-hidden border-l border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/55"
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right ||
              event.clientY < bounds.top || event.clientY > bounds.bottom) event.currentTarget.close();
        }}
      >
        <div className="flex h-full flex-col">
          <header className="flex shrink-0 items-start justify-between gap-4 border-b border-border bg-card p-5">
            <div>
              <h2 id={titleId} className="text-lg font-semibold">2027 ECA/CCA evaluation</h2>
              <p id={descriptionId} className="mt-1 text-sm text-muted-foreground">{candidateName}</p>
            </div>
            <Button variant="ghost" size="icon" onClick={() => dialog.current?.close()} aria-label="Close evaluation">
              <X className="h-5 w-5" aria-hidden="true" />
            </Button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">
            {rubric ? hasOpened && <RubricDetails rubric={rubric} candidateId={candidateId} workspaceId={workspaceId} /> : state.status === "error" ? (
              <div className="space-y-3">
                <p role="alert" className="text-sm text-foreground">{state.message}</p>
                <Button variant="outline" size="sm" onClick={evaluate}>Try again</Button>
              </div>
            ) : state.status === "unavailable" ? (
              <p className="text-sm text-muted-foreground">There is too little application evidence to evaluate this profile.</p>
            ) : (
              <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <LoaderCircle className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
                Evaluating activities against the rubric…
              </p>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
