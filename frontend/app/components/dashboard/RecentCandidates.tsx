"use client";

import { useRouter } from "next/navigation";
import type { KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { ApplicationStatusLabel, StatusLabel, ScoreValue } from "@/components/ui/status-label";
import type { ApplicationStatus } from "@/api/candidate";
import { DataPanel, DataTable, DataTd, DataTh } from "@/components/ui/data-panel";
import { formatRelativeTime, parseScore } from "@/lib/display";

interface RecentCandidate {
  id: string | number;
  name: string;
  applicationNumber: string | null;
  grade10?: string;
  grade12?: string;
  gpa?: string | null;
  status: string;
  applicationStatus: ApplicationStatus | null;
  dateAdded?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface RecentCandidatesTableProps {
  limit?: number;
  onRowClick?: (id: string) => void;
  candidates?: RecentCandidate[];
  isLoading?: boolean;
}

const RecentCandidatesTable = ({
  limit = 5,
  onRowClick,
  candidates: profileCandidates,
  isLoading = false,
}: RecentCandidatesTableProps) => {
  const router = useRouter();
  const candidates = (profileCandidates || []).slice(0, limit);

  const openCandidate = (id: string | number) => {
    const candidateId = String(id);
    if (onRowClick) {
      onRowClick(candidateId);
      return;
    }
    router.push(`/candidate/${candidateId}`);
  };

  const handleRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, id: string | number) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openCandidate(id);
    }
  };

  return (
    <DataPanel>
      <DataTable>
        <thead>
          <tr>
            <DataTh className="w-[30%]">Applicant</DataTh>
            <DataTh className="w-[10%]">Academic score</DataTh>
            <DataTh className="w-[18%]">Review status</DataTh>
            <DataTh className="w-[18%]">Application status</DataTh>
            <DataTh className="w-[14%]">Last updated</DataTh>
            <DataTh className="w-[10%]" align="right">
              Action
            </DataTh>
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            [0, 1, 2].map((row) => (
              <tr key={row}>
                <DataTd colSpan={6}>
                  <div className="h-10 rounded-lg bg-muted animate-pulse" />
                </DataTd>
              </tr>
            ))
          ) : candidates.length === 0 ? (
            <tr>
              <td colSpan={6} className="py-16 text-center text-sm text-muted-foreground">
                No recent applicants yet.
              </td>
            </tr>
          ) : (
            candidates.map((candidate) => {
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
                        <p className="text-sm font-medium text-foreground truncate">{candidate.name}</p>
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
                  <DataTd>
                    <span className="text-sm text-muted-foreground">
                      {formatRelativeTime(candidate.updatedAt || candidate.createdAt || candidate.dateAdded)}
                    </span>
                  </DataTd>
                  <DataTd
                    align="right"
                    onClick={(event) => event.stopPropagation()}
                    onKeyDown={(event) => event.stopPropagation()}
                  >
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 px-3"
                      onClick={() => openCandidate(candidate.id)}
                    >
                      View
                    </Button>
                  </DataTd>
                </tr>
              );
            })
          )}
        </tbody>
      </DataTable>
    </DataPanel>
  );
};

export default RecentCandidatesTable;
