# API Endpoints for Evaluation

The backend serves the following endpoints. Workspace-scoped requests need a `workspaceId` in the query string or request body. Authenticated requests use the session cookie. Write requests require `X-Requested-With: XMLHttpRequest`.

| Method | Endpoint | Type | Current behavior |
|---|---|---|---|
| GET | `/health` | Non-AI | Reports process liveness and uptime. |
| GET | `/ready` | Non-AI | Checks PostgreSQL and Redis. Returns `503` if either is unavailable. |
| POST | `/api/auth/register` | Non-AI | Registers a user and issues the session cookie. |
| POST | `/api/auth/login` | Non-AI | Authenticates the user and issues the session cookie. |
| POST | `/api/auth/logout` | Non-AI | Revokes the session and clears the cookie. |
| GET | `/api/auth/me` | Non-AI | Returns the signed-in user and workspace memberships. |
| GET | `/api/user/profile` | Non-AI | Returns dashboard metrics, recent candidates, and workspace membership. |
| GET | `/api/candidates` | Non-AI | Lists visible candidates with application numbers. The Candidates page handles search, filters, sorting, and pagination. |
| GET | `/api/candidates/:id` | Non-AI | Returns the candidate profile, academic records, saved questions, and any interview session records. |
| POST | `/api/candidates/:id/assign` | Non-AI | Assigns a workspace reviewer. Admin access required. |
| DELETE | `/api/candidates/:id` | Non-AI | Soft-deletes the candidate. Admin access required. |
| GET | `/api/candidates/:id/transcript-analysis` | Non-AI | Reads the latest saved transcript analysis. Reviewers can read their assigned candidates. |
| POST | `/api/candidates/import/nopaperforms` | Non-AI | Starts or resumes an import and returns `202`. Accepts `applicationStatus` of `all`, `completed`, or `pending`. Admin access required in the configured workspace. |
| GET | `/api/candidates/import/nopaperforms` | Non-AI | Returns the latest import state and the counts for saved pages, or `null` before the first run. Admin access required in the configured workspace. |
| POST | `/api/upload/pdf` | AI via worker | Accepts a multipart `file` of up to 10 MB, stores it, and queues parsing. Returns `201` when queued. |
| POST | `/api/candidates/:id/ai-summary` | AI via worker | Returns `202` with `pending` when queued. Returns `200` when a saved result is available or the candidate is unavailable for evaluation. |
| GET | `/api/candidates/:id/ai-summary` | Non-AI | Returns `idle`, `pending`, `ready`, `failed`, or `unavailable`. |
| POST | `/api/ai/questions/generate` | AI | Generates interview questions from a candidate or supplied context. Candidate-specific questions are saved and reused. |

## Workflows still pending

| Workflow | Status |
|---|---|
| Manual candidate creation and editing | The parsed data review screen has local controls. There are no `POST /api/candidates` or `PATCH /api/candidates/:id` routes. |
| Interview history and comparison | Candidate details include the stored session relation. The history screen uses sample data, and question generation saves questions without creating session versions. There are no dedicated session or comparison endpoints. |
| Candidate export | The export screen shows confirmation messages. There is no candidate export endpoint. |

## Screens for a live evaluation

1. Login and Dashboard for authentication, metrics, and recent candidates.
2. Candidates for application IDs, NoPaperForms import progress, and reviewer assignment.
3. Candidate Profile for Class 9 subject marks and the ECA and CCA evaluation.
4. AI Questions for generating and reloading saved questions.
5. Upload for PDF submission and queueing.
