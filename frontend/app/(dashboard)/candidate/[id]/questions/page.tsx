"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ChevronDown,
  GraduationCap,
  Info,
  Languages,
  Lightbulb,
  Loader2,
  RefreshCw,
  Scale,
  Scissors,
  Shield,
  Sparkles,
  Target,
  Type,
  Users,
} from "lucide-react";
import {
  createExpectedAnswer,
  generateInterviewQuestions,
  rewriteQuestion,
  saveQuestionText,
  type InterviewQuestion,
  type RewriteMode,
} from "@/api/ai";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { cn } from "@/lib/utils";

const categoryConfig: Record<string, { label: string; color: string; icon: React.ElementType }> = {
  academic: { label: "Academic depth", color: "bg-primary/10 text-primary ring-primary/20", icon: GraduationCap },
  motivation: { label: "Motivation", color: "bg-amber-50 text-amber-800 ring-amber-200", icon: Target },
  leadership: { label: "Leadership", color: "bg-emerald-50 text-emerald-700 ring-emerald-200", icon: Users },
  ethics: { label: "Integrity", color: "bg-sky-50 text-sky-700 ring-sky-200", icon: Shield },
  problem_solving: { label: "Decision-making", color: "bg-orange-50 text-orange-700 ring-orange-200", icon: Lightbulb },
};

const DIMENSION_TO_CATEGORY: Record<string, string> = {
  "Depth of Thinking": "academic",
  "Learning Ability": "academic",
  Curiosity: "motivation",
  "Decision-Making": "problem_solving",
  "Intellectual Honesty": "ethics",
};

const difficultyLabel: Record<InterviewQuestion["difficulty"], string> = { easy: "Easy", medium: "Medium", hard: "Hard" };

const REWRITE_ACTIONS: Array<{ mode: RewriteMode; label: string; icon: React.ElementType }> = [
  { mode: "shorter", label: "Shorten", icon: Scissors },
  { mode: "simpler", label: "Simpler English", icon: Type },
  { mode: "hindi", label: "Hindi", icon: Languages },
];

type PerQuestion = {
  busy?: RewriteMode | "save" | "answer";
  preview?: { mode: RewriteMode; text: string };
  error?: string;
};

const capitalise = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

/** Expected answers come back as "- " bullet lines; render them as a list. */
function ExpectedAnswer({ text }: { text: string }) {
  const points = text
    .split("\n")
    .map((line) => line.replace(/^\s*[-•*]\s*/, "").trim())
    .filter(Boolean);
  return (
    <ul className="list-disc space-y-1 pl-4 text-sm leading-relaxed text-foreground/85 marker:text-primary/60">
      {points.map((point, index) => (
        <li key={index}>{point}</li>
      ))}
    </ul>
  );
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

export default function AIQuestionsPage() {
  const { id } = useParams<{ id: string }>();
  const { selectedWorkspaceId } = useWorkspace();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [activeFilter, setActiveFilter] = useState<string>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<InterviewQuestion[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState("");
  const [state, setState] = useState<Record<string, PerQuestion>>({});

  const presentCategories = useMemo(
    () => Object.keys(categoryConfig).filter((key) => questions.some((q) => q.category === key)),
    [questions]
  );
  const filtered = useMemo(
    () => (activeFilter === "all" ? questions : questions.filter((q) => q.category === activeFilter)),
    [activeFilter, questions]
  );

  const patch = (questionId: string, next: PerQuestion | ((current: PerQuestion) => PerQuestion)) =>
    setState((all) => ({
      ...all,
      [questionId]: typeof next === "function" ? next(all[questionId] ?? {}) : next,
    }));

  const generateQuestions = useCallback(
    async (regenerate = false) => {
      if (!selectedWorkspaceId) return;
      try {
        setIsGenerating(true);
        setError("");
        setOpenId(null);
        setState({});

        const response = await generateInterviewQuestions({
          workspaceId: selectedWorkspaceId,
          candidateId: Number(id),
          count: 6,
          difficulty: "medium",
          regenerate,
        });

        setQuestions(
          response.questions.map((item, index) => ({
            id: item.id ?? `Q${index + 1}`,
            category: DIMENSION_TO_CATEGORY[item.dimension] || "academic",
            difficulty: item.difficulty,
            question: item.question,
            dimension: item.dimension,
            thinkingType: item.cognitive_type,
            rationale: item.why_this_question,
            sourceText: item.anchor,
            expectedAnswer: item.expected_answer ?? null,
          }))
        );
        setActiveFilter("all");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to generate questions");
      } finally {
        setIsGenerating(false);
      }
    },
    [id, selectedWorkspaceId]
  );

  useEffect(() => {
    if (searchParams.get("generate") === "1") {
      generateQuestions();
    }
  }, [generateQuestions, searchParams]);

  const runRewrite = async (question: InterviewQuestion, mode: RewriteMode) => {
    if (!selectedWorkspaceId) return;
    patch(question.id, { busy: mode });
    try {
      const { question: text } = await rewriteQuestion(selectedWorkspaceId, question.id, mode);
      patch(question.id, { preview: { mode, text } });
    } catch (err) {
      patch(question.id, { error: err instanceof Error ? err.message : "Could not rewrite the question" });
    }
  };

  const acceptRewrite = async (question: InterviewQuestion, text: string) => {
    if (!selectedWorkspaceId) return;
    patch(question.id, (current) => ({ ...current, busy: "save", error: undefined }));
    try {
      const saved = await saveQuestionText(selectedWorkspaceId, question.id, text);
      setQuestions((list) => list.map((q) => (q.id === question.id ? { ...q, question: saved.question } : q)));
      patch(question.id, {});
    } catch (err) {
      patch(question.id, (current) => ({
        ...current,
        busy: undefined,
        error: err instanceof Error ? err.message : "Could not save the question",
      }));
    }
  };

  const loadExpectedAnswer = async (question: InterviewQuestion) => {
    if (!selectedWorkspaceId) return;
    patch(question.id, (current) => ({ ...current, busy: "answer", error: undefined }));
    try {
      const { expectedAnswer } = await createExpectedAnswer(selectedWorkspaceId, question.id);
      setQuestions((list) => list.map((q) => (q.id === question.id ? { ...q, expectedAnswer } : q)));
      patch(question.id, (current) => ({ ...current, busy: undefined }));
    } catch (err) {
      patch(question.id, (current) => ({
        ...current,
        busy: undefined,
        error: err instanceof Error ? err.message : "Could not generate the expected answer",
      }));
    }
  };

  const backButton = (
    <Button variant="ghost" size="sm" onClick={() => router.push(`/candidate/${id}`)} className="gap-1.5 text-muted-foreground">
      <ArrowLeft className="w-4 h-4" /> Back to profile
    </Button>
  );

  if (isGenerating && questions.length === 0) {
    return (
      <div className="mx-auto max-w-4xl space-y-6 fade-in">
        {backButton}
        <div className="rounded-2xl border border-border bg-card p-12 text-center">
          <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground">Generating interview questions…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5 fade-in">
      {backButton}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Interview questions</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {questions.length
              ? `${questions.length} questions written for this applicant's profile.`
              : "Questions written for this applicant's profile."}
          </p>
        </div>
        {questions.length > 0 ? (
          <Button
            variant="outline"
            onClick={() => {
              if (window.confirm("Generate a new set of questions? The current questions for this applicant will be replaced.")) {
                void generateQuestions(true);
              }
            }}
            disabled={isGenerating}
            className="gap-2"
          >
            <RefreshCw className={cn("w-4 h-4", isGenerating && "animate-spin")} />
            {isGenerating ? "Regenerating…" : "Regenerate questions"}
          </Button>
        ) : (
          <Button onClick={() => void generateQuestions()} disabled={isGenerating} className="gap-2">
            <Sparkles className="w-4 h-4" />
            {isGenerating ? "Generating…" : "Generate questions"}
          </Button>
        )}
      </div>

      {questions.length > 0 ? (
        <div className="flex gap-3 rounded-xl border border-primary/20 bg-accent/60 p-3.5 text-xs leading-relaxed text-accent-foreground">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            <span className="font-semibold">Detailed view</span> shows, for each question: what it assesses and the type
            of thinking it tests, the part of the applicant&rsquo;s profile it comes from, why it was chosen, and{" "}
            <span className="font-semibold">what a strong answer would cover</span>. All of this is drafted by AI as a guide
            for the interviewer. It is not a model answer or a scoring key, so use your own judgement.
          </p>
        </div>
      ) : null}

      {presentCategories.length > 1 ? (
        <div className="flex flex-wrap gap-2">
          {["all", ...presentCategories].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveFilter(cat)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                activeFilter === cat
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground"
              )}
            >
              {cat === "all" ? `All (${questions.length})` : categoryConfig[cat].label}
            </button>
          ))}
        </div>
      ) : null}

      {error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</div>
      ) : null}

      {questions.length === 0 && !isGenerating ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">
          Click &ldquo;Generate questions&rdquo; to create interview questions for this applicant.
        </div>
      ) : null}

      <ol className="space-y-3">
        {filtered.map((q) => {
          const cat = categoryConfig[q.category] || categoryConfig.academic;
          const CatIcon = cat.icon;
          const number = questions.indexOf(q) + 1;
          const s = state[q.id] ?? {};
          const open = openId === q.id;
          const busy = Boolean(s.busy);

          return (
            <li
              key={q.id}
              className={cn(
                "rounded-2xl border bg-card p-5 shadow-[var(--shadow-card)] transition-colors",
                open ? "border-primary/40" : "border-border"
              )}
            >
              <div className="flex items-start gap-4">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                  {number}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", cat.color)}>
                      <CatIcon className="h-3 w-3" /> {cat.label}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {difficultyLabel[q.difficulty] ?? "Medium"} · {capitalise(q.thinkingType)}
                    </span>
                  </div>

                  <div className="flex items-start gap-2">
                    <p className="flex-1 text-[15px] font-medium leading-relaxed text-foreground">{q.question}</p>
                    <CopyButton text={q.question} label="Copy question" />
                  </div>

                  {s.preview ? (
                    <div className="mt-3 rounded-xl border border-primary/30 bg-accent/50 p-3">
                      <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-accent-foreground">
                        {REWRITE_ACTIONS.find((a) => a.mode === s.preview?.mode)?.label} version
                      </p>
                      <p className="text-[15px] leading-relaxed text-foreground">{s.preview.text}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button size="sm" onClick={() => void acceptRewrite(q, s.preview!.text)} disabled={busy}>
                          {s.busy === "save" ? "Saving…" : "Use this version"}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => patch(q.id, {})} disabled={busy}>
                          Keep original
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    {REWRITE_ACTIONS.map(({ mode, label, icon: Icon }) => (
                      <Button
                        key={mode}
                        size="sm"
                        variant="outline"
                        className="h-8 gap-1.5 rounded-full px-3 text-xs"
                        onClick={() => void runRewrite(q, mode)}
                        disabled={busy}
                      >
                        {s.busy === mode ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Icon className="h-3.5 w-3.5" />}
                        {label}
                      </Button>
                    ))}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto h-8 gap-1 px-2.5 text-xs text-primary hover:text-primary"
                      onClick={() => setOpenId(open ? null : q.id)}
                      aria-expanded={open}
                    >
                      {open ? "Hide details" : "Detailed view"}
                      <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
                    </Button>
                  </div>

                  {s.error ? <p className="mt-2 text-xs text-destructive">{s.error}</p> : null}

                  {open ? (
                    <div className="mt-4 grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
                      <DetailRow label="What it assesses">
                        <p className="flex items-center gap-1.5 text-sm text-foreground">
                          <Scale className="h-3.5 w-3.5 text-muted-foreground" /> {q.dimension}
                          <span className="text-muted-foreground">· {capitalise(q.thinkingType)}</span>
                        </p>
                      </DetailRow>
                      <DetailRow label="From the profile">
                        <p className="text-sm leading-relaxed text-foreground/85">{q.sourceText}</p>
                      </DetailRow>
                      <div className="sm:col-span-2">
                        <DetailRow label="Why this question">
                          <p className="text-sm leading-relaxed text-foreground/85">{q.rationale}</p>
                        </DetailRow>
                      </div>
                      <div className="rounded-xl bg-muted/60 p-3.5 sm:col-span-2">
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                            What a strong answer covers
                          </p>
                          {q.expectedAnswer ? <CopyButton text={q.expectedAnswer} label="Copy expected answer" /> : null}
                        </div>
                        {q.expectedAnswer ? (
                          <ExpectedAnswer text={q.expectedAnswer} />
                        ) : (
                          <div className="flex flex-wrap items-center gap-3">
                            <p className="text-sm text-muted-foreground">Not generated for this question yet.</p>
                            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => void loadExpectedAnswer(q)} disabled={busy}>
                              {s.busy === "answer" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                              {s.busy === "answer" ? "Generating…" : "Generate expected answer"}
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
