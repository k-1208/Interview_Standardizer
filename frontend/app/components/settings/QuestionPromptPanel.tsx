"use client";

import { useCallback, useEffect, useState } from "react";
import { MessageSquareText, RotateCcw } from "lucide-react";
import {
  getQuestionPrompt,
  resetQuestionPrompt,
  saveQuestionPrompt,
  type QuestionPromptSettings,
} from "@/api/questionPrompt";
import { Button } from "@/components/ui/button";
import { DataPanel } from "@/components/ui/data-panel";
import { cn } from "@/lib/utils";

const formatDate = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/**
 * Admin-only: view and edit the instructions used to generate interview
 * questions, or go back to the built-in default. Applicant data and the JSON
 * output format are always added by the server, so they are not editable here.
 */
export function QuestionPromptPanel({ workspaceId }: { workspaceId: number }) {
  const [settings, setSettings] = useState<QuestionPromptSettings | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<"save" | "reset" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const apply = (next: QuestionPromptSettings) => {
    setSettings(next);
    setDraft(next.prompt);
  };

  const load = useCallback(async () => {
    try {
      setError("");
      apply(await getQuestionPrompt(workspaceId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load the question prompt");
    }
  }, [workspaceId]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (kind: "save" | "reset") => {
    setBusy(kind);
    setError("");
    setNotice("");
    try {
      apply(kind === "save" ? await saveQuestionPrompt(workspaceId, draft) : await resetQuestionPrompt(workspaceId));
      setNotice(
        kind === "save"
          ? "Saved. New and regenerated questions use this prompt."
          : "Reset to the default prompt."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(null);
    }
  };

  const dirty = settings !== null && draft !== settings.prompt;
  const tooLong = settings !== null && draft.length > settings.maxLength;

  return (
    <DataPanel className="p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
            <MessageSquareText className="w-4 h-4 text-muted-foreground" strokeWidth={1.5} /> Interview question prompt
          </h2>
          <p className="text-xs text-muted-foreground mt-1 max-w-2xl">
            Instructions the AI follows when it writes interview questions. The applicant&rsquo;s profile, the five
            evaluation dimensions, the question count and the answer format are added automatically. To try a change,
            save it and use <span className="font-medium text-foreground">Regenerate questions</span> on an applicant.
          </p>
        </div>
        {settings ? (
          <span
            className={cn(
              "shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium",
              settings.isCustom
                ? "bg-accent text-accent-foreground border-primary/25"
                : "bg-muted text-muted-foreground border-border"
            )}
          >
            {settings.isCustom
              ? `Custom${settings.updatedAt ? ` · saved ${formatDate(settings.updatedAt)}` : ""}`
              : "Default prompt"}
          </span>
        ) : null}
      </div>

      {settings === null && !error ? <p className="text-sm text-muted-foreground">Loading…</p> : null}

      {settings ? (
        <>
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            spellCheck={false}
            aria-label="Interview question prompt"
            className="h-[28rem] w-full resize-y rounded-xl border border-input bg-background p-3 font-mono text-xs leading-relaxed text-foreground focus:outline-none focus:ring-2 focus:ring-ring/40"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className={cn("text-[11px]", tooLong ? "text-destructive" : "text-muted-foreground")}>
              {draft.length.toLocaleString()} / {settings.maxLength.toLocaleString()} characters
              {dirty ? " · unsaved changes" : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              {dirty ? (
                <Button variant="ghost" onClick={() => setDraft(settings.prompt)} disabled={busy !== null}>
                  Discard changes
                </Button>
              ) : null}
              <Button
                variant="outline"
                className="gap-2"
                disabled={busy !== null || (!settings.isCustom && !dirty)}
                onClick={() => {
                  if (window.confirm("Reset to the default prompt? Your custom prompt will be deleted.")) void run("reset");
                }}
              >
                <RotateCcw className="w-4 h-4" />
                {busy === "reset" ? "Resetting…" : "Reset to default"}
              </Button>
              <Button onClick={() => void run("save")} disabled={busy !== null || !dirty || !draft.trim() || tooLong}>
                {busy === "save" ? "Saving…" : "Save prompt"}
              </Button>
            </div>
          </div>
        </>
      ) : null}

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {notice ? <p className="text-sm text-primary">{notice}</p> : null}
    </DataPanel>
  );
}
