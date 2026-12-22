"use client";

import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { StatusLabel } from "@/components/ui/status-label";
import { statusConfig } from "@/lib/display";
import { updateCandidateStatus, type ReviewStatus } from "@/api/candidate";
import { cn } from "@/lib/utils";

/** Review-status dropdown. Saves on change and rolls back if the save fails. */
export function StatusPicker({
  candidateId, workspaceId, status, canEdit, onChange, className,
}: {
  candidateId: number;
  workspaceId: number;
  status: string;
  canEdit: boolean;
  onChange?: (status: ReviewStatus) => void;
  className?: string;
}) {
  const [value, setValue] = useState(status);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change(next: string) {
    if (next === value) return;
    const previous = value;
    setValue(next);
    setSaving(true);
    setError(null);
    try {
      await updateCandidateStatus(candidateId, workspaceId, next as ReviewStatus);
      onChange?.(next as ReviewStatus);
    } catch (err) {
      setValue(previous);
      setError(err instanceof Error ? err.message : "Could not update the status");
    } finally {
      setSaving(false);
    }
  }

  if (!canEdit) return <StatusLabel status={value} />;

  return (
    <span className={cn("inline-flex flex-col", className)}>
      <Select value={value} onValueChange={(next) => void change(next)} disabled={saving}>
        <SelectTrigger
          aria-label="Review status"
          className="h-8 w-auto min-w-[168px] gap-2 rounded-full bg-card px-3 text-[13px]"
        >
          <span className="flex items-center gap-2">
            <StatusLabel status={value} />
            {saving ? <LoaderCircle className="h-3.5 w-3.5 motion-safe:animate-spin text-muted-foreground" aria-hidden="true" /> : null}
          </span>
        </SelectTrigger>
        <SelectContent>
          {Object.entries(statusConfig).map(([key]) => (
            <SelectItem key={key} value={key}>
              <StatusLabel status={key} />
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error ? <span role="alert" className="mt-1 text-xs text-destructive">{error}</span> : null}
    </span>
  );
}
