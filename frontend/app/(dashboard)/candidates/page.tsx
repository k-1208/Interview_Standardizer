"use client";

import { applicantsViewKey } from "@/lib/applicantsView";

import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { Search, CheckCircle2, ChevronLeft, ChevronRight, UserCheck, RefreshCw, MessageSquareText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataPanel, DataTable, DataTd, DataTh } from "@/components/ui/data-panel";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { ApplicationStatusLabel, StatusLabel, ScoreValue } from "@/components/ui/status-label";
import {
  formatRelativeTime,
  formatRole,
  formatUpdatedSummary,
  parseScore,
  statusConfig,
} from "@/lib/display";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import {
  getCandidates, assignReviewer, getNoPaperFormsImportStatus, importNoPaperFormsCandidates,
  type ApplicationImportStatus, type ApplicationStatusFilter, type CandidateListItem,
} from "@/api/candidate";
import { getProfile } from "@/api/user";

type WorkspaceMember = {
  role?: string;
  userId?: number;
  email?: string;
  user?: {
    id?: number;
    name?: string | null;
    email?: string | null;
  };
};

const PAGE_SIZE = 10;
const isImportActive = (status: ApplicationImportStatus | null | undefined) =>
  status?.state === "queued" || status?.state === "running" || status?.state === "retrying";
// The list view (filters, sort, page) is kept per workspace for this browser tab,
// so it is still there after opening an applicant and coming back.
type ShortlistFilter = "all" | "shortlisted" | "not_shortlisted";
type QuestionsFilter = "all" | "generated" | "not_generated";
type ListView = {
  search: string;
  boardFilter: string;
  statusFilter: string;
  applicationFilter: ApplicationStatusFilter;
  shortlistFilter: ShortlistFilter;
  questionsFilter: QuestionsFilter;
  sortBy: string;
  currentPage: number;
};
const DEFAULT_VIEW: ListView = {
  search: "", boardFilter: "all", statusFilter: "all", applicationFilter: "all", shortlistFilter: "all", questionsFilter: "all", sortBy: "date", currentPage: 1,
};
const viewStorageKey = applicantsViewKey;
const readSavedView = (workspaceId: number): ListView => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(viewStorageKey(workspaceId)) || "null") as Partial<ListView> | null;
    if (!saved || typeof saved !== "object") return DEFAULT_VIEW;
    const text = (value: unknown, fallback: string) => (typeof value === "string" ? value : fallback);
    return {
      search: text(saved.search, DEFAULT_VIEW.search),
      boardFilter: text(saved.boardFilter, DEFAULT_VIEW.boardFilter),
      statusFilter: text(saved.statusFilter, DEFAULT_VIEW.statusFilter),
      applicationFilter: ["all", "completed", "pending"].includes(saved.applicationFilter as string)
        ? saved.applicationFilter as ApplicationStatusFilter
        : DEFAULT_VIEW.applicationFilter,
      shortlistFilter: ["all", "shortlisted", "not_shortlisted"].includes(saved.shortlistFilter as string)
        ? saved.shortlistFilter as ShortlistFilter
        : DEFAULT_VIEW.shortlistFilter,
      questionsFilter: ["all", "generated", "not_generated"].includes(saved.questionsFilter as string)
        ? saved.questionsFilter as QuestionsFilter
        : DEFAULT_VIEW.questionsFilter,
      sortBy: ["date", "name", "score"].includes(saved.sortBy as string) ? saved.sortBy as string : DEFAULT_VIEW.sortBy,
      currentPage: Number.isSafeInteger(saved.currentPage) && (saved.currentPage as number) > 0
        ? saved.currentPage as number
        : DEFAULT_VIEW.currentPage,
    };
  } catch {
    return DEFAULT_VIEW;
  }
};

const filterTriggerClass =
  "h-10 w-auto min-w-[148px] shrink-0 whitespace-nowrap rounded-full bg-background border-border text-xs font-medium shadow-none";

export default function CandidateDatabasePage() {
  const router = useRouter();
  const { selectedWorkspaceId } = useWorkspace();
  const [search, setSearch] = useState("");
  const [boardFilter, setBoardFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [applicationFilter, setApplicationFilter] = useState<ApplicationStatusFilter>("all");
  const [shortlistFilter, setShortlistFilter] = useState<ShortlistFilter>("all");
  const [questionsFilter, setQuestionsFilter] = useState<QuestionsFilter>("all");
  const [importFilter, setImportFilter] = useState<ApplicationStatusFilter>("all");
  const [importWorkspaceId, setImportWorkspaceId] = useState<number | null>(null);
  const [importState, setImportState] = useState<{
    workspaceId: number; status: ApplicationImportStatus | null; error?: string;
  } | null>(null);
  const [startingImport, setStartingImport] = useState(false);
  const [startedImport, setStartedImport] = useState<{ workspaceId: number; runId: string } | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [sortBy, setSortBy] = useState<string>("date");
  const [currentPage, setCurrentPage] = useState(1);
  const [candidates, setCandidates] = useState<CandidateListItem[]>([]);
  const [workspaceMembers, setWorkspaceMembers] = useState<WorkspaceMember[]>([]);
  const [userRole, setUserRole] = useState<string>("reviewer");
  const [isLoading, setIsLoading] = useState(true);
  const [assigningId, setAssigningId] = useState<number | null>(null);
  const [assignSuccess, setAssignSuccess] = useState<string>("");
  // Workspace whose saved view has been applied; nothing is saved before that.
  const [restoredWorkspaceId, setRestoredWorkspaceId] = useState<number | null>(null);

  useEffect(() => {
    const workspaceId = Number(selectedWorkspaceId);
    if (!Number.isFinite(workspaceId) || workspaceId <= 0) return;
    const view = readSavedView(workspaceId);
    setSearch(view.search);
    setBoardFilter(view.boardFilter);
    setStatusFilter(view.statusFilter);
    setApplicationFilter(view.applicationFilter);
    setShortlistFilter(view.shortlistFilter);
    setQuestionsFilter(view.questionsFilter);
    setSortBy(view.sortBy);
    setCurrentPage(view.currentPage);
    setRestoredWorkspaceId(workspaceId);
  }, [selectedWorkspaceId]);

  useEffect(() => {
    if (restoredWorkspaceId === null || restoredWorkspaceId !== Number(selectedWorkspaceId)) return;
    const view: ListView = { search, boardFilter, statusFilter, applicationFilter, shortlistFilter, questionsFilter, sortBy, currentPage };
    try {
      sessionStorage.setItem(viewStorageKey(restoredWorkspaceId), JSON.stringify(view));
    } catch {
      // Storage full or blocked: the view just won't be remembered.
    }
  }, [restoredWorkspaceId, selectedWorkspaceId, search, boardFilter, statusFilter, applicationFilter, shortlistFilter, questionsFilter, sortBy, currentPage]);

  // Changing a filter or the sort starts again from the first page.
  const updateFilter = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setCurrentPage(1);
  };

  useEffect(() => {
    const workspaceId = Number(selectedWorkspaceId);
    if (!Number.isFinite(workspaceId) || workspaceId <= 0) {
      setIsLoading(false);
      return;
    }

    let isMounted = true;
    setIsLoading(true);

    const loadData = async () => {
      try {
        const [candidateResult, profileResult] = await Promise.allSettled([
          getCandidates(workspaceId),
          getProfile(workspaceId),
        ]);

        if (!isMounted) return;

        if (candidateResult.status === "fulfilled") {
          const data = candidateResult.value;
          setCandidates(data.candidates || []);
          setImportWorkspaceId(data.canImportNoPaperForms ? workspaceId : null);
          if (data.userRole) {
            setUserRole(data.userRole);
          }
        } else {
          console.error("[candidates] failed to load applicants", candidateResult.reason);
          setCandidates([]);
          setImportWorkspaceId(null);
        }

        if (profileResult.status === "fulfilled") {
          const data = profileResult.value;
          const role = data?.membership?.role || data?.position?.role;
          setWorkspaceMembers(Array.isArray(data?.organizationUsers) ? data.organizationUsers : []);
          if (role) {
            setUserRole(role);
          }
        } else {
          console.error("[candidates] failed to load profile", profileResult.reason);
          setWorkspaceMembers([]);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    loadData();

    return () => {
      isMounted = false;
    };
  }, [selectedWorkspaceId, refreshVersion]);

  const isAdminOrSuper = useMemo(() => ["super_admin", "admin"].includes(userRole), [userRole]);
  const canImport = isAdminOrSuper && importWorkspaceId === Number(selectedWorkspaceId);
  const workspaceId = Number(selectedWorkspaceId);
  const currentImport = importState?.workspaceId === workspaceId ? importState : null;
  const importStatus = currentImport?.status;
  const importPending = startingImport || isImportActive(importStatus);
  const canResumeImport = importStatus?.state === "failed" && importStatus.statusFilter === importFilter;
  const showApplicationFilter = canImport || candidates.some((candidate) => candidate.applicationStatus);

  useEffect(() => {
    if (!canImport) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let activeRun = startedImport?.workspaceId === workspaceId ? startedImport.runId : undefined;

    const pollImport = async () => {
      try {
        const status = await getNoPaperFormsImportStatus(workspaceId);
        if (cancelled) return;
        setImportState({ workspaceId, status });
        if (!status) return;
        if (isImportActive(status)) {
          activeRun = status.runId;
          timer = setTimeout(pollImport, 3_000);
        } else if (status.runId === activeRun && status.pages > 0) {
          setRefreshVersion((version) => version + 1);
        }
      } catch (error) {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : "Unable to check the sync.";
        setImportState((current) => ({
          workspaceId,
          status: current?.workspaceId === workspaceId ? current.status : null,
          error: message,
        }));
        timer = setTimeout(pollImport, 5_000);
      }
    };

    void pollImport();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [canImport, workspaceId, startedImport]);

  const handleImport = async () => {
    if (!canImport || importPending) return;
    setStartingImport(true);
    try {
      const status = await importNoPaperFormsCandidates(workspaceId, importFilter);
      setImportState({ workspaceId, status });
      setStartedImport({ workspaceId, runId: status.runId });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to start the sync.";
      setImportState((current) => ({
        workspaceId,
        status: current?.workspaceId === workspaceId ? current.status : null,
        error: message,
      }));
    } finally {
      setStartingImport(false);
    }
  };

  const importError = currentImport?.error || (importStatus?.state === "failed" ? importStatus.message : undefined);
  const importSummary = importStatus
    ? `${importStatus.fetched.toLocaleString()} applications read across ${importStatus.pages.toLocaleString()} pages. ${importStatus.created.toLocaleString()} added, ${importStatus.updated.toLocaleString()} updated, ${importStatus.unchanged.toLocaleString()} unchanged, ${importStatus.skipped.toLocaleString()} skipped.`
    : "";
  const lastSynced = importStatus?.state === "completed" && importStatus.completedAt
    ? new Date(importStatus.completedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : null;
  const importMessage = importStatus?.state === "queued" ? "Sync queued."
    : importStatus?.state === "retrying" ? "The sync will retry automatically."
    : importStatus?.state === "completed" ? (lastSynced ? `Last synced ${lastSynced}.` : "Sync complete.")
    : importStatus?.state === "failed" ? "Sync stopped."
    : importStatus?.state === "running" ? "Sync in progress." : "";

  const assignableMembers = useMemo(() => {
    return workspaceMembers.filter((member) => {
      const role = member.role || "reviewer";
      const userId = member.user?.id || member.userId;
      return userId && ["super_admin", "admin", "reviewer"].includes(role);
    });
  }, [workspaceMembers]);

  const memberById = useMemo(() => {
    const map = new Map<number, WorkspaceMember>();
    for (const member of assignableMembers) {
      const userId = Number(member.user?.id || member.userId);
      if (Number.isFinite(userId)) map.set(userId, member);
    }
    return map;
  }, [assignableMembers]);

  const handleAssignReviewer = async (candidateId: number, reviewerIdValue: string) => {
    const workspaceId = Number(selectedWorkspaceId);
    const reviewerId = Number(reviewerIdValue);
    if (!Number.isFinite(workspaceId) || workspaceId <= 0 || !Number.isFinite(reviewerId)) {
      return;
    }

    setAssignSuccess("");
    setAssigningId(candidateId);

    try {
      await assignReviewer(candidateId, workspaceId, reviewerId);

      const assignedMember = memberById.get(reviewerId);
      const assignedReviewer = assignedMember
        ? {
            id: reviewerId,
            name: assignedMember.user?.name || assignedMember.email || "Team Member",
            email: assignedMember.user?.email || assignedMember.email,
          }
        : null;

      setCandidates((current) =>
        current.map((candidate) =>
          candidate.id === candidateId
            ? { ...candidate, assignedReviewerId: reviewerId, assignedReviewer }
            : candidate
        )
      );
      setAssignSuccess("");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Couldn't assign evaluator. Please try again.";
      console.error("[candidates] failed to assign reviewer", error);
      setAssignSuccess(message);
    } finally {
      setAssigningId(null);
    }
  };

  const questionsGeneratedCount = useMemo(
    () => candidates.filter((c) => (c.questionCount ?? 0) > 0).length,
    [candidates]
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = candidates.filter((c) => {
      const haystack = `${c.name} ${c.applicationNumber || ""} ${c.degree || ""} ${c.board || ""} ${c.assignedReviewer?.name || ""}`.toLowerCase();
      const matchSearch = !query || haystack.includes(query) || String(c.id).includes(query);
      const matchBoard = boardFilter === "all" || c.board === boardFilter;
      const matchStatus = statusFilter === "all" || c.status === statusFilter;
      const matchApplication = applicationFilter === "all" || c.applicationStatus === applicationFilter;
      const matchShortlist = shortlistFilter === "all"
        || (shortlistFilter === "shortlisted" ? Boolean(c.shortlisted) : !c.shortlisted);
      const hasQuestions = (c.questionCount ?? 0) > 0;
      const matchQuestions = questionsFilter === "all"
        || (questionsFilter === "generated" ? hasQuestions : !hasQuestions);
      return matchSearch && matchBoard && matchStatus && matchApplication && matchShortlist && matchQuestions;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "score") return (parseScore(b.grade12) || 0) - (parseScore(a.grade12) || 0);
      return new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime();
    });
  }, [candidates, search, boardFilter, statusFilter, applicationFilter, shortlistFilter, questionsFilter, sortBy]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, pageCount);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const pageItems = filtered.slice(pageStart, pageStart + PAGE_SIZE);

  const boards = useMemo(
    () => [
      ...new Set(
        candidates
          .map((c) => c.board)
          .filter((board) => typeof board === "string" && board.trim().length > 0)
      ),
    ],
    [candidates]
  );

  const latestUpdatedAt = filtered[0]?.updatedAt || filtered[0]?.createdAt;
  const from = filtered.length ? pageStart + 1 : 0;
  const to = Math.min(pageStart + PAGE_SIZE, filtered.length);

  const openCandidate = (id: number) => {
    router.push(`/candidate/${id}`);
  };

  const handleRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, id: number) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openCandidate(id);
    }
  };

  const renderEvaluator = (candidate: CandidateListItem) => {
    const assigned = candidate.assignedReviewer;
    const assignedMember = assigned?.id ? memberById.get(assigned.id) : undefined;
    const assignedName = assigned?.name || "Unassigned";
    const assignedRole = formatRole(assignedMember?.role || "reviewer");

    if (!isAdminOrSuper) {
      if (!assigned) return <span className="text-sm text-muted-foreground">Unassigned</span>;
      return (
        <div className="flex items-center gap-2.5 min-w-0">
          <InitialsAvatar name={assignedName} />
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground truncate">
              {assignedName}
              <span className="ml-1.5 font-normal text-muted-foreground">· {assignedRole}</span>
            </p>
          </div>
        </div>
      );
    }

    return (
      <Select
        value={candidate.assignedReviewerId ? String(candidate.assignedReviewerId) : undefined}
        onValueChange={(val) => handleAssignReviewer(candidate.id, val)}
        disabled={assigningId === candidate.id}
      >
        <SelectTrigger className="h-auto w-full max-w-[220px] border-0 bg-transparent shadow-none px-0 py-0 focus:ring-0 [&>svg]:text-muted-foreground/70">
          {assigned ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <InitialsAvatar name={assignedName} />
              <span className="text-sm font-medium text-foreground truncate">
                {assignedName}
                <span className="ml-1.5 font-normal text-muted-foreground">· {assignedRole}</span>
              </span>
            </div>
          ) : (
            <span className="text-sm text-muted-foreground">Assign evaluator</span>
          )}
        </SelectTrigger>
        <SelectContent>
          {assignableMembers.length === 0 ? (
            <div className="p-2 text-xs text-muted-foreground text-center">No evaluators found</div>
          ) : (
            assignableMembers.map((member) => {
              const userId = member.user?.id || member.userId;
              const name = member.user?.name || member.email || "Team Member";
              return (
                <SelectItem key={userId} value={String(userId)}>
                  {name}
                  <span className="text-muted-foreground"> · {formatRole(member.role || "reviewer")}</span>
                </SelectItem>
              );
            })
          )}
        </SelectContent>
      </Select>
    );
  };

  return (
    <div className="fade-in">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-6">
        <div>
          <p className="text-xs font-medium text-muted-foreground">Admissions</p>
          <h1 className="text-[28px] leading-tight font-semibold tracking-tight text-foreground mt-1">Applicants</h1>
          <p className="text-sm text-muted-foreground mt-1.5">
            {userRole === "reviewer"
              ? "Review and evaluate your assigned applicant profiles."
              : "Manage applications, review progress, and evaluator assignments."}
          </p>
        </div>
        {isAdminOrSuper ? (
          <div className="flex flex-wrap gap-2 self-start">
            {canImport ? (
              <>
                <Select value={importFilter} onValueChange={(value: ApplicationStatusFilter) => setImportFilter(value)} disabled={importPending}>
                  <SelectTrigger aria-label="Applications to sync" className={filterTriggerClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All applications</SelectItem>
                    <SelectItem value="completed">Completed only</SelectItem>
                    <SelectItem value="pending">Pending only</SelectItem>
                  </SelectContent>
                </Select>
                <Button variant="outline" className="h-10 rounded-full" onClick={handleImport} disabled={importPending}>
                  <RefreshCw className={`w-4 h-4 ${importPending ? "animate-spin" : ""}`} />
                  {importPending ? "Syncing…" : canResumeImport ? "Resume sync" : "Sync applicants"}
                </Button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {canImport ? (
        <div className="mb-4 space-y-1 text-sm">
          <p className="text-muted-foreground">Applicants sync from NoPaperForms automatically every 3 hours.</p>
          {importMessage ? (
            <p role="status" className="text-muted-foreground">
              {importMessage} {importSummary}
              {importStatus?.restarted ? " An expired cursor caused some applications to be read again." : ""}
            </p>
          ) : null}
          {importError ? <p role="alert" className="text-destructive">{importError}</p> : null}
        </div>
      ) : null}

      {assignSuccess ? (
        <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{assignSuccess}</span>
        </div>
      ) : null}

      <DataPanel>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3 sm:px-4">
          <div className="relative w-full lg:max-w-[420px]">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Search name, application ID, board..."
              value={search}
              onChange={(e) => updateFilter(setSearch)(e.target.value)}
              className="h-10 pl-10 rounded-full bg-background border-border shadow-none"
            />
          </div>
          <div className="flex items-center gap-2 overflow-x-auto">
            {showApplicationFilter ? (
              <Select value={applicationFilter} onValueChange={updateFilter<ApplicationStatusFilter>(setApplicationFilter)}>
                <SelectTrigger aria-label="Application status" className={filterTriggerClass}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Any application status</SelectItem>
                  <SelectItem value="completed">Completed applications</SelectItem>
                  <SelectItem value="pending">Pending applications</SelectItem>
                </SelectContent>
              </Select>
            ) : null}
            {showApplicationFilter ? (
              <Select value={shortlistFilter} onValueChange={updateFilter<ShortlistFilter>(setShortlistFilter)}>
                <SelectTrigger aria-label="Shortlisting" className={filterTriggerClass}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Any shortlisting</SelectItem>
                  <SelectItem value="shortlisted">Shortlisted</SelectItem>
                  <SelectItem value="not_shortlisted">Not shortlisted</SelectItem>
                </SelectContent>
              </Select>
            ) : null}
            <Select value={questionsFilter} onValueChange={updateFilter<QuestionsFilter>(setQuestionsFilter)}>
              <SelectTrigger aria-label="Interview questions" className={filterTriggerClass}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Any questions</SelectItem>
                <SelectItem value="generated">Questions generated ({questionsGeneratedCount})</SelectItem>
                <SelectItem value="not_generated">No questions yet</SelectItem>
              </SelectContent>
            </Select>
            <Select value={statusFilter} onValueChange={updateFilter(setStatusFilter)}>
              <SelectTrigger className={filterTriggerClass}>
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {Object.entries(statusConfig).map(([key, config]) => (
                  <SelectItem key={key} value={key}>
                    {config.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={boardFilter} onValueChange={updateFilter(setBoardFilter)}>
              <SelectTrigger className={filterTriggerClass}>
                <SelectValue placeholder="Board" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All boards</SelectItem>
                {boards.map((board) => (
                  <SelectItem key={board} value={board}>
                    {board}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={sortBy} onValueChange={updateFilter(setSortBy)}>
              <SelectTrigger className={filterTriggerClass}>
                <SelectValue placeholder="Sort" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="date">Newest first</SelectItem>
                <SelectItem value="name">Name A–Z</SelectItem>
                <SelectItem value="score">Academic score high–low</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="px-4 pb-3 flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <p>
            <span className="font-semibold text-foreground">{filtered.length}</span>
            {` applicant${filtered.length === 1 ? "" : "s"} in this view`}
          </p>
          <p>{formatUpdatedSummary(latestUpdatedAt)}</p>
        </div>

        <DataTable>
          <thead>
            <tr>
              <DataTh className="w-[27%]">Applicant</DataTh>
              <DataTh className="w-[9%]">Academic score</DataTh>
              <DataTh className="w-[15%]">Review status</DataTh>
              <DataTh className="w-[17%]">Application status</DataTh>
              <DataTh className="w-[20%]">Evaluator</DataTh>
              <DataTh className="w-[12%]" align="right">
                Updated
              </DataTh>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              [0, 1, 2, 3, 4].map((row) => (
                <tr key={row}>
                  <DataTd colSpan={6}>
                    <div className="h-10 rounded-lg bg-muted animate-pulse" />
                  </DataTd>
                </tr>
              ))
            ) : pageItems.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-20 text-center text-sm text-muted-foreground">
                  {userRole === "reviewer" && candidates.length > 0 ? (
                    <div className="space-y-2">
                      <UserCheck className="w-8 h-8 text-muted-foreground/40 mx-auto" />
                      <p className="text-sm font-medium text-foreground">No assigned applicants</p>
                      <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                        You currently have no applicant evaluations assigned to you.
                      </p>
                    </div>
                  ) : (
                    "No applicants match the current filters."
                  )}
                </td>
              </tr>
            ) : (
              pageItems.map((candidate) => {
                const score = parseScore(candidate.grade12) ?? parseScore(candidate.gpa);

                return (
                  <tr
                    key={candidate.id}
                    tabIndex={0}
                    onClick={() => openCandidate(candidate.id)}
                    onKeyDown={(event) => handleRowKeyDown(event, candidate.id)}
                    className="cursor-pointer hover:bg-muted/60 transition-colors outline-none focus-visible:bg-muted/60"
                  >
                    <DataTd>
                      <div className="flex items-center gap-3 min-w-0">
                        <InitialsAvatar name={candidate.name} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <p className="text-sm font-medium text-foreground truncate">{candidate.name}</p>
                            {candidate.shortlisted ? (
                              <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
                                Shortlisted
                              </span>
                            ) : null}
                            {candidate.questionCount ? (
                              <span
                                title={`${candidate.questionCount} interview questions generated`}
                                className="shrink-0 inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[11px] font-medium text-accent-foreground ring-1 ring-inset ring-primary/25"
                              >
                                <MessageSquareText className="h-3 w-3" aria-hidden />
                                {candidate.questionCount} questions
                              </span>
                            ) : null}
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5 truncate">
                            {candidate.applicationNumber ? `Application ID: ${candidate.applicationNumber}` : "Application ID unavailable"}
                          </p>
                        </div>
                      </div>
                    </DataTd>
                    <DataTd>
                      <ScoreValue score={score} />
                    </DataTd>
                    <DataTd>
                      <StatusLabel status={candidate.status} />
                    </DataTd>
                    <DataTd>
                      <ApplicationStatusLabel status={candidate.applicationStatus} />
                    </DataTd>
                    <DataTd
                      onClick={(event) => {
                        if (isAdminOrSuper) event.stopPropagation();
                      }}
                      onKeyDown={(event) => {
                        if (isAdminOrSuper) event.stopPropagation();
                      }}
                    >
                      {renderEvaluator(candidate)}
                    </DataTd>
                    <DataTd align="right">
                      <span className="text-sm text-muted-foreground">
                        {formatRelativeTime(candidate.updatedAt || candidate.createdAt)}
                      </span>
                    </DataTd>
                  </tr>
                );
              })
            )}
          </tbody>
        </DataTable>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3">
          <p className="text-xs text-muted-foreground">
            Showing {from}–{to} of {filtered.length}
          </p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="min-w-8 h-8 rounded-lg border border-border bg-card text-muted-foreground disabled:opacity-40"
              disabled={safePage === 1}
              onClick={() => setCurrentPage((page) => Math.max(1, Math.min(page, pageCount) - 1))}
              aria-label="Previous page"
            >
              <ChevronLeft className="w-4 h-4 mx-auto" />
            </button>
            <span className="min-w-8 h-8 rounded-lg border border-border bg-muted text-foreground text-xs font-medium flex items-center justify-center">
              {safePage}
            </span>
            <button
              type="button"
              className="min-w-8 h-8 rounded-lg border border-border bg-card text-muted-foreground disabled:opacity-40"
              disabled={safePage === pageCount}
              onClick={() => setCurrentPage((page) => Math.min(pageCount, page + 1))}
              aria-label="Next page"
            >
              <ChevronRight className="w-4 h-4 mx-auto" />
            </button>
          </div>
        </div>
      </DataPanel>
    </div>
  );
}
