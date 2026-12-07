"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ClipboardCheck, LoaderCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { requestCandidateAiSummary, type CandidateAiSummary } from "@/api/candidate";

type Rubric = NonNullable<CandidateAiSummary["activityRubric"]>;
type EvaluationState =
  | { status: "idle" | "loading" | "unavailable" }
  | { status: "ready"; rubric: Rubric }
  | { status: "error"; message: string };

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

function RubricDetails({ rubric }: { rubric: Rubric }) {
  const domains = [
    { label: "ECA", domain: rubric.eca },
    { label: "CCA", domain: rubric.cca },
  ];
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">AI assessment for reviewer verification. One award per supported tier.</p>
      {domains.map(({ label, domain }) => (
        <section key={label} className="space-y-4 rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-semibold">{label} total</h3>
            <span className="rounded-full bg-muted px-3 py-1 text-sm font-semibold tabular-nums text-foreground">
              {domain.score}/{domain.maximum}
            </span>
          </div>
          {domain.ratings.length === 0 ? (
            <p className="text-sm text-muted-foreground">No supported tiers found in the application.</p>
          ) : domain.ratings.map((rating) => (
            <div key={rating.criterionId} className="space-y-3 border-t border-border pt-3">
              <div>
                <h4 className="text-sm font-semibold">{label} tier {rating.score} · +{rating.score} points</h4>
                <p className="mt-1 text-sm leading-relaxed">{rating.criterion}</p>
              </div>
              <p className="text-sm leading-relaxed text-muted-foreground">{rating.rationale}</p>
              {rating.footnotes.length ? (
                <div className="space-y-1">
                  <h5 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Footnotes for this criterion</h5>
                  {rating.footnotes.map((note) => <p key={note} className="text-xs leading-relaxed text-muted-foreground">{note}</p>)}
                </div>
              ) : null}
              <div>
                <h5 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Cited application evidence</h5>
                <div className="mt-2 space-y-2">
                  {rating.evidence.map(({ sourceId, quote }) => (
                    <figure key={`${sourceId}:${quote}`} className="rounded-lg border border-border bg-muted/40 p-3">
                      <figcaption className="mb-1 text-xs font-medium text-muted-foreground">{sourceLabel(sourceId)}</figcaption>
                      <blockquote className="whitespace-pre-wrap break-words text-sm leading-relaxed">“{quote}”</blockquote>
                    </figure>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </section>
      ))}
      {rubric.reviewNotes.length ? (
        <section className="rounded-xl border border-border bg-card p-4">
          <h3 className="mb-2 text-sm font-semibold">Review notes</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {rubric.reviewNotes.map((note, index) => <li key={`${index}:${note}`}>{note}</li>)}
          </ul>
        </section>
      ) : null}
      <p className="text-xs text-muted-foreground">
        Low Opportunity adjustment · {rubric.lowOpportunityBonus === null ? "Awaiting verified classification for the +2 adjustment" : `+${rubric.lowOpportunityBonus}`}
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
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<EvaluationState>({ status: "idle" });

  function evaluate() {
    setState({ status: "loading" });
    setAttempt((current) => current + 1);
  }

  function openPanel() {
    dialog.current?.showModal();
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
        <ClipboardCheck className="h-4 w-4" aria-hidden="true" /> Evaluate score
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-dvh w-full max-w-lg overflow-hidden border-l border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/55"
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
            {rubric ? <RubricDetails rubric={rubric} /> : state.status === "error" ? (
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
