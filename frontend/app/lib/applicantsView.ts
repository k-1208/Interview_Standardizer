/** sessionStorage key for the Applicants list view (filters, sort, page) of one workspace. */
export const applicantsViewKey = (workspaceId: number) => `applicants:view:${workspaceId}`;

/** Open the Applicants list with these filters applied (everything else reset). */
export function saveApplicantsFilters(workspaceId: number, filters: Record<string, string>) {
  try {
    sessionStorage.setItem(applicantsViewKey(workspaceId), JSON.stringify({ ...filters, currentPage: 1 }));
  } catch {
    // Storage can be unavailable (private mode); the list then opens unfiltered.
  }
}
