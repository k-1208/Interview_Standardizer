"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ElementType, type ReactNode } from "react";
import { useParams, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  GraduationCap,
  Code2,
  Sparkles,
  MessageSquare,
  BookOpen,
  Trophy,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Trash2,
  Award,
} from "lucide-react";
import {
  deleteCandidate,
  getCandidateById,
  type CandidateAiSummary,
  type CandidateDetailResponse,
} from "@/api/candidate";
import { sendInterviewBot } from "@/api/ai";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import { DataPanel } from "@/components/ui/data-panel";
import { CopyButton } from "@/components/ui/copy-button";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { ApplicationStatusLabel } from "@/components/ui/status-label";
import { StatusPicker } from "@/components/ui/status-picker";
import { candidateMeta } from "@/lib/display";
import CandidateScoreEvaluation, { groupByTier } from "@/components/dashboard/CandidateScoreEvaluation";

const academicOrder = ["9th", "10th", "11th", "12th"];
const academicLabel = (standard: string) => {
  if (/^\d+(st|nd|rd|th)$/.test(standard)) return `Class ${standard.replace(/(st|nd|rd|th)$/, "")}`;
  return standard || "Academic record";
};
const examLabel = (examName: string) => examName || "Competitive exam";
const APPLICATION_NUMBER_FIELD = "Application number";

// NoPaperForms sends exam dates as Unix timestamps (seconds, midnight IST).
const formatExamDate = (value: string | null | undefined) => {
  const text = value?.trim();
  if (!text) return null;
  if (!/^\d{9,11}$/.test(text)) return text;
  const date = new Date(Number(text) * 1000);
  return Number.isNaN(date.getTime())
    ? text
    : date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
};


/**
 * Topics of the NoPaperForms written responses (keyed by the stored title).
 * The API returns only answers, so these are written from the form's limits and
 * what applicants answer; "Anything else" is the form's published wording.
 */
const ESSAY_TOPICS: Record<string, { prompt: string; limit: number }> = {
  "Motivation essay": {
    prompt: "Why do you want to study engineering and technology? What sparked your interest, and how have you explored it?",
    limit: 300,
  },
  "Academic context": {
    prompt: "Optional: anything about your grades or academic record that the marks alone don't show.",
    limit: 300,
  },
  "Anything else": {
    prompt: "Is there anything else which you would like to share with us which would help us understand you better?",
    limit: 150,
  },
};

function ProfileSection({
  title,
  icon: Icon,
  children,
  className,
  meta,
}: {
  title: string;
  icon: ElementType;
  children: ReactNode;
  className?: string;
  meta?: ReactNode;
}) {
  return (
    <DataPanel className={className}>
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border">
        <div className="flex items-center gap-2 min-w-0">
          <Icon className="w-4 h-4 text-muted-foreground shrink-0" strokeWidth={1.75} />
          <h2 className="text-sm font-semibold text-foreground truncate">{title}</h2>
        </div>
        {meta ? <div className="text-xs text-muted-foreground shrink-0">{meta}</div> : null}
      </div>
      <div className="p-4">{children}</div>
    </DataPanel>
  );
}

function EmptyText({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

function SubHeading({ children }: { children: ReactNode }) {
  return <h3 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground mb-2">{children}</h3>;
}

function BulletList({ items, empty }: { items: string[]; empty: string }) {
  if (!items.length) return <EmptyText>{empty}</EmptyText>;

  return (
    <ul className="space-y-1.5">
      {items.map((item, index) => (
        <li key={`${item}-${index}`} className="text-sm text-foreground/90 leading-relaxed flex items-start gap-2.5">
          <span className="mt-2 h-1 w-1 rounded-full bg-muted-foreground/60 shrink-0" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

/** Text clamped to a few lines; the toggle only appears when it actually overflows. */
function ExpandableText({
  text,
  lines = 3,
  moreLabel = "Show more",
  className = "",
}: {
  text: string;
  lines?: 3 | 6;
  moreLabel?: string;
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);
  const clamp = lines === 6 ? "line-clamp-6" : "line-clamp-3";

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || expanded) return;
    const measure = () => setOverflows(element.scrollHeight - element.clientHeight > 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text, expanded]);

  return (
    <div>
      <p ref={ref} className={`whitespace-pre-wrap break-words ${className} ${expanded ? "" : clamp}`}>{text}</p>
      {overflows || expanded ? (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="mt-1 text-xs font-medium text-primary hover:underline"
        >
          {expanded ? "Show less" : moreLabel}
        </button>
      ) : null}
    </div>
  );
}

type ActivityItem = { key: string; name: string; category?: string; details: string[]; achievement?: string };

/**
 * Applications store each activity as "Category: Name · Participation: X · Years: Y"
 * and each achievement as "Name: text". Pair them so every activity shows its
 * achievement once, instead of two lists that repeat each other.
 */
function buildActivityItems(activities: string[], achievements: string[]): ActivityItem[] {
  const remaining = [...achievements];
  const items: ActivityItem[] = activities.map((raw, index) => {
    const [head, ...rest] = raw.split(" · ");
    const categoryMatch = /^([A-Za-z][A-Za-z -]{1,24}):\s+(.+)$/.exec(head);
    const category = categoryMatch?.[1];
    const name = (categoryMatch?.[2] ?? head).trim();
    const details = rest.map((part) => {
      const [label, ...valueParts] = part.split(": ");
      const value = valueParts.join(": ").trim();
      if (!value) return part.trim();
      if (label === "Participation") return value;
      if (label === "Years") return /^\d+$/.test(value) ? `${value} ${value === "1" ? "year" : "years"}` : `${value} years`;
      return `${label}: ${value}`;
    });
    const matchIndex = remaining.findIndex((achievement) => achievement.startsWith(`${name}: `));
    const achievement = matchIndex === -1 ? undefined : remaining.splice(matchIndex, 1)[0].slice(name.length + 2).trim();
    return { key: `a-${index}`, name, category, details, achievement };
  });
  for (const [index, achievement] of remaining.entries()) {
    items.push({ key: `x-${index}`, name: "", details: [], achievement });
  }
  return items;
}

function ActivitiesSection({ activities, achievements }: { activities: string[]; achievements: string[] }) {
  const items = useMemo(() => buildActivityItems(activities, achievements), [activities, achievements]);
  return (
    <ProfileSection
      title="Activities & achievements"
      icon={Trophy}
      meta={activities.length ? `${activities.length} ${activities.length === 1 ? "activity" : "activities"}` : undefined}
    >
      {items.length === 0 ? (
        <EmptyText>No activities or achievements listed.</EmptyText>
      ) : (
        <ul className="divide-y divide-border/70 -my-2">
          {items.map((item) => (
            <li key={item.key} className="py-3">
              {item.name ? (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="text-sm font-medium text-foreground">{item.name}</p>
                  {item.category ? (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                      {item.category}
                    </span>
                  ) : null}
                  {item.details.length ? (
                    <span className="text-xs text-muted-foreground">{item.details.join(" · ")}</span>
                  ) : null}
                </div>
              ) : null}
              {item.achievement ? (
                <div className={item.name ? "mt-1" : ""}>
                  <ExpandableText text={item.achievement} className="text-sm text-foreground/75 leading-relaxed" />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </ProfileSection>
  );
}

type ActivityRubric = NonNullable<CandidateAiSummary["activityRubric"]>;

/** ECA/CCA rubric score: each domain is its highest tier, total out of 15. */
function ActivityScoreSection({ rubric }: { rubric: ActivityRubric | undefined }) {
  if (!rubric) {
    return (
      <ProfileSection title="ECA / CCA score" icon={Award}>
        <EmptyText>Click Evaluate score for ECA / CCA.</EmptyText>
      </ProfileSection>
    );
  }
  const domains = [
    { label: "ECA", domain: rubric.eca },
    { label: "CCA", domain: rubric.cca },
  ] as const;
  return (
    <ProfileSection
      title="ECA / CCA score"
      icon={Award}
      meta={<span className="text-sm font-semibold text-foreground tabular-nums">{rubric.total.score}/{rubric.total.maximum}</span>}
    >
      <div className="space-y-4">
        {domains.map(({ label, domain }) => {
          const tiers = groupByTier(domain);
          return (
            <div key={label}>
              <div className="flex items-baseline justify-between gap-2">
                <SubHeading>{label === "ECA" ? "Extracurricular" : "Co-curricular"}</SubHeading>
                <span className="text-sm font-semibold tabular-nums">
                  {domain.score}<span className="text-xs font-medium text-muted-foreground">/{domain.maximum}</span>
                </span>
              </div>
              {tiers.length === 0 ? (
                <EmptyText>No achievements meet a {label} tier.</EmptyText>
              ) : (
                <ul className="space-y-2">
                  {tiers.map(([tier, ratings], index) => (
                    <li key={tier} className="flex gap-2.5">
                      <span
                        className={`mt-0.5 inline-flex h-5 min-w-9 shrink-0 items-center justify-center rounded-md px-1.5 text-[11px] font-semibold tabular-nums ${
                          index === 0 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                        }`}
                        title={index === 0 ? "Counts toward the score" : "Listed for reference"}
                      >
                        {label} {tier}
                      </span>
                      <ul className="min-w-0 flex-1 space-y-0.5">
                        {ratings.map((rating, ratingIndex) => (
                          <li
                            key={`${rating.criterionId}:${ratingIndex}`}
                            className="group flex items-start justify-between gap-1 text-sm leading-snug text-foreground/90"
                          >
                            <span className="min-w-0">{rating.title}</span>
                            <CopyButton
                              text={`${label} ${tier}: ${rating.title}`}
                              label={`Copy ${label} achievement`}
                              className="-my-1 h-6 w-6 opacity-60 group-hover:opacity-100"
                            />
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Highest tier counts in each domain. Open Check ECA / CCA for reasons and cited evidence.
        </p>
      </div>
    </ProfileSection>
  );
}

function CandidateSummarySection({ candidate }: { candidate: CandidateDetailResponse["candidate"] }) {
  const summary = candidate.aiSummary;
  const insights = summary?.keyInsights.length ? summary.keyInsights : candidate.strengths;
  const growth = summary?.growthAreas.length ? summary.growthAreas : candidate.growthAreas;
  const text = summary?.summary || candidate.summary;

  return (
    <ProfileSection title="AI summary" icon={Sparkles}>
      {text ? (
        <p className="text-sm text-foreground/85 leading-relaxed">{text}</p>
      ) : (
        <EmptyText>Run Evaluate score to generate a summary from the application.</EmptyText>
      )}
      {insights.length ? (
        <div className="mt-4">
          <SubHeading>Key insights</SubHeading>
          <BulletList items={insights} empty="" />
        </div>
      ) : null}
      {growth.length ? (
        <div className="mt-4">
          <SubHeading>Growth areas</SubHeading>
          <BulletList items={growth} empty="" />
        </div>
      ) : null}
    </ProfileSection>
  );
}

// Class 9 has no overall score on the application form, only per-subject
// marks, so the card shows total obtained / total maximum over the subjects
// that have numeric marks.
const numericMark = (value: string) => {
  const text = value.trim();
  return /^\d+(?:\.\d+)?$/.test(text) ? Number(text) : null;
};

function percentageFromSubjects(subjects: { maximumMarksOrGrade: string; obtainedMarksOrGrade: string }[]) {
  let obtained = 0;
  let maximum = 0;
  let used = 0;
  let total = 0;
  for (const subject of subjects) {
    if (!subject.maximumMarksOrGrade.trim() && !subject.obtainedMarksOrGrade.trim()) continue;
    total += 1;
    const max = numericMark(subject.maximumMarksOrGrade);
    const got = numericMark(subject.obtainedMarksOrGrade);
    if (max === null || got === null || max <= 0 || got > max) continue;
    obtained += got;
    maximum += max;
    used += 1;
  }
  // All zeros means placeholder entries, not real marks.
  if (!used || obtained === 0) return null;
  return { percentage: Math.round((obtained / maximum) * 10_000) / 100, used, total };
}

export default function CandidateProfilePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { selectedWorkspaceId, meData } = useWorkspace();
  const currentRole = meData?.workspaces?.find(
    (membership) => Number(membership.workspace.id) === selectedWorkspaceId
  )?.role;
  const canDelete = currentRole === "super_admin" || currentRole === "admin";
  const [candidateData, setCandidateData] = useState<CandidateDetailResponse["candidate"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expandedExamIds, setExpandedExamIds] = useState<number[]>([]);
  const [selectedAcademicId, setSelectedAcademicId] = useState<number | null>();
  const [showBotModal, setShowBotModal] = useState(false);
  const [meetingUrl, setMeetingUrl] = useState("");
  const [botName, setBotName] = useState("Plaksha Interview Bot");
  const [botError, setBotError] = useState("");
  const [botSuccess, setBotSuccess] = useState("");
  const [isSendingBot, setIsSendingBot] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);

  const handleEvaluationSummary = useCallback((candidateId: number, workspaceId: number, summary: CandidateAiSummary) => {
    setCandidateData((current) =>
      current?.id === candidateId && current.workspaceId === workspaceId
        ? { ...current, aiSummary: summary, activityRubricPending: false }
        : current
    );
  }, []);

  const handleDelete = async () => {
    if (!selectedWorkspaceId) return;
    try {
      setDeleteError("");
      setIsDeleting(true);
      await deleteCandidate(Number(id), selectedWorkspaceId);
      setShowDeleteModal(false);
      router.push("/candidates");
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Failed to delete applicant");
    } finally {
      setIsDeleting(false);
    }
  };

  useEffect(() => {
    if (!selectedWorkspaceId) return;
    let current = true;

    const loadCandidate = async () => {
      try {
        setLoading(true);
        setError("");
        const data = await getCandidateById(Number(id), selectedWorkspaceId);
        if (current) {
          setCandidateData(data.candidate);
          setSelectedAcademicId(undefined);
        }
      } catch (fetchError) {
        const message = fetchError instanceof Error ? fetchError.message : "Failed to load applicant";
        if (current) setError(message);
      } finally {
        if (current) setLoading(false);
      }
    };

    loadCandidate();
    return () => { current = false; };
  }, [id, selectedWorkspaceId]);

  const candidate = candidateData?.id === Number(id) && candidateData.workspaceId === selectedWorkspaceId
    ? candidateData
    : null;
  const academicRecords = useMemo(() => {
    if (!candidate) return [];

    return [...candidate.academicRecords].sort((left, right) => {
      const leftIndex = academicOrder.indexOf(left.standard);
      const rightIndex = academicOrder.indexOf(right.standard);
      if (leftIndex !== -1 && rightIndex !== -1) return leftIndex - rightIndex;
      if (leftIndex !== -1) return -1;
      if (rightIndex !== -1) return 1;
      return left.standard.localeCompare(right.standard);
    });
  }, [candidate]);

  const toggleExamRecord = (examId: number) => {
    setExpandedExamIds((current) =>
      current.includes(examId) ? current.filter((idValue) => idValue !== examId) : [...current, examId]
    );
  };

  if (loading) {
    return (
      <div className="space-y-5 fade-in">
        <div className="h-8 w-36 rounded-md bg-muted animate-pulse" />
        <div className="h-36 rounded-2xl bg-card border border-border animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="h-72 rounded-2xl bg-card border border-border animate-pulse" />
          <div className="h-72 rounded-2xl bg-card border border-border animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !candidate) {
    return (
      <div className="space-y-4 fade-in">
        <Button variant="ghost" size="sm" onClick={() => router.push("/candidates")} className="gap-1.5 text-muted-foreground">
          <ArrowLeft className="w-4 h-4" /> Back to applicants
        </Button>
        <DataPanel className="p-6 text-sm text-muted-foreground">{error || "Applicant not found"}</DataPanel>
      </div>
    );
  }

  const meta = candidateMeta(candidate.degree, candidate.board);
  const applicationNumber = candidate.parsedFields?.find((field) => field.field === APPLICATION_NUMBER_FIELD)?.value;
  const headerFacts = [
    applicationNumber ? `Application ID ${applicationNumber}` : null,
    meta || null,
    candidate.gpa ? `GPA ${candidate.gpa}` : null,
  ].filter(Boolean);
  const selectedRecord = selectedAcademicId == null
    ? undefined
    : academicRecords.find((record) => record.id === selectedAcademicId);
  // Form order (motivation essay first); other titles keep their order after these.
  const essayOrder = Object.keys(ESSAY_TOPICS);
  const essayRank = (title: string) => (essayOrder.includes(title) ? essayOrder.indexOf(title) : essayOrder.length);
  const essays = [...(candidate.essays ?? [])].sort((a, b) => essayRank(a.title) - essayRank(b.title));

  return (
    <div className="mx-auto w-full max-w-7xl space-y-4 fade-in">
      <button
        type="button"
        onClick={() => router.push("/candidates")}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft className="w-4 h-4" /> Applicants
      </button>

      {/* Header: identity, key facts and actions */}
      <DataPanel>
        <div className="p-4 sm:p-5">
          <div className="flex items-start gap-4 min-w-0">
            <InitialsAvatar name={candidate.name} size="md" className="h-12 w-12 text-sm shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <h1 className="text-xl font-semibold tracking-tight text-foreground">{candidate.name}</h1>
                <StatusPicker
                  candidateId={candidate.id}
                  workspaceId={candidate.workspaceId}
                  status={candidate.status}
                  canEdit={candidate.canEdit}
                  onChange={(status) => setCandidateData((current) => (current ? { ...current, status } : current))}
                />
                {candidate.applicationStatus ? <ApplicationStatusLabel status={candidate.applicationStatus} /> : null}
                {candidate.shortlisted ? (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30">
                    Shortlisted
                  </span>
                ) : null}
              </div>
              <p className="mt-1 text-sm text-muted-foreground break-words">
                {[...headerFacts, candidate.email].join(" · ")}
              </p>
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-border flex flex-wrap items-center gap-2">
            <Button onClick={() => router.push(`/candidate/${id}/questions?generate=1`)} className="gap-1.5">
              <MessageSquare className="w-4 h-4" />
              {candidate.interviewQuestions?.length
                ? `Open interview questions (${candidate.interviewQuestions.length})`
                : "Generate questions"}
            </Button>
            <CandidateScoreEvaluation
              key={`${candidate.workspaceId}:${candidate.id}`}
              candidateId={candidate.id}
              workspaceId={candidate.workspaceId}
              candidateName={candidate.name}
              savedRubric={candidate.aiSummary?.activityRubric}
              onSummary={handleEvaluationSummary}
            />
            <Button
              variant="outline"
              onClick={() => {
                setBotError("");
                setBotSuccess("");
                setShowBotModal(true);
              }}
              className="gap-1.5"
            >
              <Sparkles className="w-4 h-4" /> Send bot
            </Button>
            <Button variant="outline" onClick={() => router.push(`/candidate/${id}/analysis`)} className="gap-1.5">
              <ClipboardList className="w-4 h-4" /> Interview analysis
            </Button>
            <div className="flex items-center gap-1 sm:ml-auto">
              {canDelete ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setDeleteError("");
                    setShowDeleteModal(true);
                  }}
                  className="gap-1.5 text-red-600 hover:text-red-700 hover:bg-red-500/10 dark:text-red-400"
                >
                  <Trash2 className="w-4 h-4" /> Delete
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </DataPanel>

      {candidate.applicationStatus === "pending" ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          This application is still pending in NoPaperForms, so some sections may be empty.
        </p>
      ) : null}

      {/* Main column (academics, activities, essays) + side column (summary, exams, skills).
          Columns stack independently, so short cards are never stretched. */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-start">
        <div className="xl:col-span-2 space-y-4 min-w-0">
          <ProfileSection title="Academic performance" icon={GraduationCap}>
            {academicRecords.length === 0 ? (
              <EmptyText>No academic records found.</EmptyText>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                {academicRecords.map((record) => {
                  const isSelected = selectedRecord?.id === record.id;
                  const hasAggregate = Boolean(record.obtainedPercentageOrCgpa);
                  const calculated = hasAggregate ? null : percentageFromSubjects(record.subjects);
                  const hasGrades = record.subjects.some((subject) => subject.obtainedMarksOrGrade.trim());
                  const value = hasAggregate
                    ? record.obtainedPercentageOrCgpa
                    : calculated ? `${calculated.percentage}%` : "—";
                  const caption = hasAggregate
                    ? record.markingScheme || "Score"
                    : calculated
                      ? calculated.used === calculated.total
                        ? "From subject marks"
                        : `From ${calculated.used} of ${calculated.total} subjects`
                      : hasGrades ? "Grades only" : "Not reported";
                  return (
                    <button
                      key={record.id}
                      type="button"
                      aria-expanded={isSelected}
                      disabled={record.subjects.length === 0}
                      onClick={() => setSelectedAcademicId(isSelected ? null : record.id)}
                      className={`group rounded-xl border p-3 text-left transition-colors disabled:cursor-default ${
                        isSelected
                          ? "border-foreground/20 bg-background"
                          : "border-transparent bg-muted enabled:hover:border-border"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-muted-foreground">{academicLabel(record.standard)}</p>
                        {record.subjects.length ? (
                          isSelected ? (
                            <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 text-muted-foreground opacity-60 group-hover:opacity-100" />
                          )
                        ) : null}
                      </div>
                      <p
                        title={value}
                        className={`mt-1.5 font-semibold tracking-tight text-foreground line-clamp-2 break-words ${
                          value.length > 16 ? "text-sm leading-snug" : "text-xl"
                        }`}
                      >
                        {value}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground truncate">{caption}</p>
                    </button>
                  );
                })}
              </div>
            )}

            {selectedRecord ? (
              <div className="mt-3 rounded-xl border border-border">
                <div className="flex items-start justify-between gap-3 px-3 py-2.5 border-b border-border">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">
                      {academicLabel(selectedRecord.standard)}
                      {selectedRecord.schoolName ? ` · ${selectedRecord.schoolName}` : ""}
                    </p>
                    {[selectedRecord.board, selectedRecord.yearOfPassing, selectedRecord.markingScheme].some(Boolean) ? (
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {[selectedRecord.board, selectedRecord.yearOfPassing, selectedRecord.markingScheme].filter(Boolean).join(" · ")}
                      </p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedAcademicId(null)}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    Close
                  </button>
                </div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Subject</th>
                      <th className="px-3 py-2 font-medium text-right w-28">Obtained</th>
                      <th className="px-3 py-2 font-medium text-right w-28">Maximum</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedRecord.subjects.map((subject) => (
                      <tr key={subject.id} className="border-t border-border/70">
                        <td className="px-3 py-1.5 text-foreground">{subject.subject}</td>
                        <td className="px-3 py-1.5 text-right font-medium text-foreground tabular-nums">{subject.obtainedMarksOrGrade || "—"}</td>
                        <td className="px-3 py-1.5 text-right text-muted-foreground tabular-nums">{subject.maximumMarksOrGrade || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </ProfileSection>

          <ActivitiesSection activities={candidate.activities} achievements={candidate.achievements} />

          <ProfileSection
            title="Essays & written responses"
            icon={BookOpen}
            meta={essays.length ? `${essays.length} ${essays.length === 1 ? "response" : "responses"}` : undefined}
          >
            {essays.length === 0 ? (
              <EmptyText>No essays found.</EmptyText>
            ) : (
              <div className="divide-y divide-border/70 -my-2">
                {essays.map((essay) => {
                  const words = essay.content.trim().split(/\s+/).filter(Boolean).length;
                  const topic = ESSAY_TOPICS[essay.title];
                  return (
                    <article key={essay.id || essay.title} className="py-3">
                      <div className="flex items-baseline justify-between gap-3">
                        <h3 className="text-sm font-semibold text-foreground">{essay.title}</h3>
                        <span className="text-[11px] text-muted-foreground shrink-0">
                          {words}
                          {topic ? ` / ${topic.limit}` : ""} words
                        </span>
                      </div>
                      {topic && (
                        <p className="mt-1 max-w-[75ch] border-l-2 border-primary/40 pl-2.5 text-xs leading-relaxed text-muted-foreground">
                          {topic.prompt}
                        </p>
                      )}
                      <div className="mt-2" />
                      <div className="max-w-[75ch]">
                        <ExpandableText
                          text={essay.content}
                          lines={6}
                          moreLabel="Read full response"
                          className="text-sm text-foreground/85 leading-relaxed"
                        />
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </ProfileSection>
        </div>

        <div className="space-y-4 min-w-0">
          <ActivityScoreSection rubric={candidate.aiSummary?.activityRubric} />
          <CandidateSummarySection candidate={candidate} />

          <ProfileSection title="Competitive exams" icon={ClipboardList}>
            {candidate.competitiveExams.length === 0 ? (
              <EmptyText>No competitive exams reported.</EmptyText>
            ) : (
              <ul className="divide-y divide-border/70 -my-2">
                {candidate.competitiveExams.map((exam) => {
                  const isExpanded = expandedExamIds.includes(exam.id);
                  const facts = [
                    exam.rankOrPercentile ? `Rank/percentile ${exam.rankOrPercentile}` : null,
                    formatExamDate(exam.testDate),
                    exam.status || null,
                    exam.result || null,
                  ].filter(Boolean);
                  const hasDetails = exam.sectionScores.length > 0 || Boolean(exam.rollNumber);
                  return (
                    <li key={exam.id} className="py-2.5">
                      <button
                        type="button"
                        disabled={!hasDetails}
                        aria-expanded={hasDetails ? isExpanded : undefined}
                        onClick={() => toggleExamRecord(exam.id)}
                        className="w-full flex items-start justify-between gap-3 text-left disabled:cursor-default"
                      >
                        <div className="min-w-0">
                          <p className="text-sm text-foreground truncate">{examLabel(exam.examName)}</p>
                          {facts.length ? <p className="text-xs text-muted-foreground mt-0.5">{facts.join(" · ")}</p> : null}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-base font-semibold text-foreground tabular-nums">{exam.totalScore || "—"}</span>
                          {hasDetails ? (
                            isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
                            )
                          ) : null}
                        </div>
                      </button>
                      {isExpanded && hasDetails ? (
                        <div className="mt-2 rounded-lg bg-muted px-3 py-2 text-sm space-y-1">
                          {exam.rollNumber ? (
                            <p className="text-xs text-muted-foreground">Roll number {exam.rollNumber}</p>
                          ) : null}
                          {exam.sectionScores.map((section) => (
                            <div key={section.id} className="flex items-center justify-between gap-3">
                              <span className="text-foreground/85">{section.section}</span>
                              <span className="font-medium text-foreground tabular-nums">{section.score}</span>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </ProfileSection>

          <ProfileSection title={candidate.applicationStatus ? "Technical background" : "Technical skills"} icon={Code2}>
            {candidate.skills.length === 0 ? (
              <EmptyText>{candidate.applicationStatus ? "No technical coursework or activities reported." : "No skills listed."}</EmptyText>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {candidate.skills.map((skill) => (
                  <span
                    key={skill}
                    className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground/85"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            )}
          </ProfileSection>
        </div>
      </div>

      {showDeleteModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-card border border-border p-6 shadow-lg">
            <h3 className="text-base font-semibold text-foreground">Delete applicant?</h3>
            <p className="mt-2 text-sm text-muted-foreground">
              {candidate.name} will be removed from the applicant list, dashboard and reviewer queues.
            </p>
            {deleteError ? (
              <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
                {deleteError}
              </div>
            ) : null}
            <div className="mt-6 flex items-center justify-end gap-2">
              <Button type="button" variant="ghost" disabled={isDeleting} onClick={() => setShowDeleteModal(false)}>
                Cancel
              </Button>
              <Button type="button" variant="destructive" disabled={isDeleting} onClick={handleDelete}>
                {isDeleting ? "Deleting..." : "Delete"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {showBotModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-card border border-border p-6 shadow-lg">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-foreground">Send bot to meeting</h3>
              <button
                type="button"
                className="text-xs text-muted-foreground hover:text-foreground"
                onClick={() => setShowBotModal(false)}
              >
                Close
              </button>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              Paste a meeting URL and we will dispatch the bot to join and capture the transcript.
            </p>
            <div className="mt-4 space-y-4">
              <div>
                <p className="text-xs font-medium text-foreground">Meeting URL</p>
                <input
                  type="url"
                  placeholder="https://zoom.us/j/123..."
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                  value={meetingUrl}
                  onChange={(e) => setMeetingUrl(e.target.value)}
                />
              </div>
              <div>
                <p className="text-xs font-medium text-foreground">Bot name</p>
                <input
                  type="text"
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                  value={botName}
                  onChange={(e) => setBotName(e.target.value)}
                />
              </div>
            </div>
            {botError ? (
              <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
                {botError}
              </div>
            ) : null}
            {botSuccess ? (
              <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600 dark:text-emerald-400">
                {botSuccess}
              </div>
            ) : null}
            <div className="mt-6 flex items-center justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setShowBotModal(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={isSendingBot}
                onClick={async () => {
                  if (!meetingUrl) {
                    setBotError("Meeting URL is required");
                    return;
                  }
                  try {
                    setBotError("");
                    setBotSuccess("");
                    setIsSendingBot(true);
                    if (!selectedWorkspaceId) {
                      setBotError("No workspace selected");
                      return;
                    }
                    await sendInterviewBot({
                      workspaceId: selectedWorkspaceId,
                      meetingUrl,
                      candidateId: Number(id),
                      botName: botName.trim() || undefined,
                    });
                    setBotSuccess("Bot is on the way to the meeting.");
                    setMeetingUrl("");
                  } catch (err) {
                    const message = err instanceof Error ? err.message : "Failed to send bot";
                    setBotError(message);
                  } finally {
                    setIsSendingBot(false);
                  }
                }}
              >
                {isSendingBot ? "Sending..." : "Send bot"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
