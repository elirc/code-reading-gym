# Tracker: build spec for LLM agents

A multi-tenant issue tracker (a small Linear or Jira). It is built as reading material, so it must look and behave like a
real production codebase, not a demo. Target size: 8k to 15k lines including tests.

## Stack (fixed; do not substitute)
- **API**:
  - Node 22, TypeScript (strict), Fastify 5, Drizzle ORM on Postgres 16, Zod for input validation;
  - pino logging;
  - sessions in an httpOnly, SameSite=Lax cookie backed by a `sessions` table, with argon2id password hashes.
- **Web**: React 18 + Vite, TanStack Query, React Router. No UI kit beyond plain CSS modules.
- **Tests**: Vitest for the API, against a real Postgres (testcontainers or a docker-compose service); Playwright for 3
  end-to-end flows.
- **Repo**: pnpm workspace with `apps/api`, `apps/web` and `packages/shared` (Zod schemas and types used by both).
- **Tooling**: docker-compose for local Postgres; GitHub Actions CI running lint, typecheck, tests and build.

## Domain

### Entities
| Entity | Key fields | Notes |
|---|---|---|
| User | id, email (unique, case-insensitive), name, password_hash, created_at | |
| Org | id, slug (unique), name, created_at | The tenant. |
| Membership | org_id, user_id, role (`owner` \| `admin` \| `member` \| `guest`), created_at | Unique (org_id, user_id). |
| Invitation | id, org_id, email, role, token_hash, expires_at, accepted_at, invited_by | Token shown once; only its hash stored. |
| Project | id, org_id, key (e.g. `WEB`), name, archived_at | Unique (org_id, key). |
| ProjectAccess | project_id, user_id | Only for guests: the projects a guest can see. |
| Issue | id, org_id, project_id, number, title, body, status, priority, assignee_id, reporter_id, created_at, updated_at, deleted_at | `number` is per project, starts at 1, has no gaps in normal use, and is never reused. Shown as `WEB-42`. |
| Comment | id, org_id, issue_id, author_id, body, created_at, edited_at, deleted_at | |
| Label | id, org_id, name, color | Unique (org_id, lower(name)). |
| IssueLabel | issue_id, label_id | |
| AuditEvent | id, org_id, actor_id, action, target_type, target_id, data (jsonb), created_at | Append-only. |

`org_id` is denormalised onto every tenant-owned table on purpose: every query filters by it.

### Status workflow
`backlog → todo → in_progress → in_review → done`; any status → `canceled`. Rules:
- `done` and `canceled` can be reopened, to `todo` only.
- Moving to `in_progress` requires an assignee.
- Only admins and owners can move an issue out of `canceled`.

### Roles and permissions
| Action | owner | admin | member | guest |
|---|---|---|---|---|
| See all projects and issues in the org | ✓ | ✓ | ✓ | only projects in ProjectAccess |
| Create or edit issues and comments | ✓ | ✓ | ✓ | ✓ (in accessible projects) |
| Edit or delete *others'* comments | ✓ | ✓ | – | – |
| Manage projects and labels | ✓ | ✓ | – | – |
| Invite members | ✓ | ✓ (not as owner) | – | – |
| Change roles and remove members | ✓ | ✓ (cannot touch owners) | – | – |
| Delete org | ✓ | – | – | – |

Invariant: an org always has at least one owner. Every mutation writes an AuditEvent in the same transaction.

### API rules
- **Routes** are REST under `/api/orgs/:orgSlug/...`. The org is resolved from the slug *and* the caller's membership,
  once, in a Fastify hook. Handlers receive `req.ctx = { userId, orgId, role, guestProjectIds }` and never read `orgId`
  from the body.
- **Unknown or forbidden resources** in another tenant return **404, not 403**. Do not reveal that the resource exists.
- **List endpoints** use **cursor pagination**: an opaque base64 cursor of `(sort_key, id)`, `limit` capped at 100, and
  a stable order with an `id` tiebreak.
- **Issue search** has these filters: status[], assignee, label[], free-text `q` (Postgres `tsvector` on title and
  body), and `updated_since`.
- **Concurrency**: `PATCH /issues/:id` accepts `If-Match: <updated_at>` and returns 409 on a stale write. Issue
  numbers are allocated safely under concurrent creates, with a per-project counter row updated in the same
  transaction.
- **Errors**: one JSON shape, `{ error: { code, message, details? } }`. Zod failures map to 400 with field details.
- **Rate limit**: login and invitation-accept are limited per IP and per email.
- **Logging**: a request id on every log line. Never log passwords, tokens or session ids.

### Web app
- **Screens**:
  - login and sign-up;
  - org switcher;
  - project list;
  - issue list (filters in the URL query string, infinite scroll on the cursor);
  - issue detail (comments, labels, status menu, assignee picker);
  - org settings (members, invitations, labels);
  - accept invitation (`/invite/:token`).
- **Optimistic updates**: status and assignee changes roll back on error, with a toast. A 409 shows "This issue changed
  since you opened it" and reloads.
- **Comments** render Markdown, sanitized (no raw HTML). Links get `rel="noopener noreferrer"`.

## Non-goals
Realtime/websockets, file attachments, email delivery (log the invite link instead), SSO, billing, notifications,
mobile apps.

## Production habits required
- SQL migrations checked in (drizzle-kit), plus a seed script with 2 orgs, 6 users across all roles, 3 projects and
  about 200 issues.
- Indexes for every list query, starting with `(org_id, project_id, number)`, `(org_id, updated_at, id)` and a GIN
  index for search.
- Config from environment variables, validated at startup. `.env.example` is committed.
- Each package's README explains how to run it, test it and seed data.
- Tests must cover:
  - permission matrix tests for every route;
  - tenant isolation tests (user in org A probes org B's ids → 404);
  - concurrent issue creation (20 parallel creates → numbers 1..20, no duplicates);
  - stale-write 409.
- No `any`, no `// @ts-ignore`, no commented-out code, no TODOs left in merged PRs.

## Build order (one pull request each; stop after each and write a PR description)
1. Workspace, tooling, CI, docker-compose, empty Fastify and Vite apps.
2. Schema, migrations, seed, Drizzle setup.
3. Auth: sign-up, login, logout, sessions, password hashing, rate limit.
4. Org context hook, memberships, org switcher.
5. Projects CRUD (admin), with archive.
6. Issues CRUD with per-project numbering and the status workflow.
7. Issue list: filters, search and cursor pagination (API and web).
8. Comments with Markdown rendering and edit/delete permissions.
9. Labels and issue labels.
10. Invitations and accept flow; role changes; the last-owner invariant.
11. Guests and ProjectAccess, through every query path.
12. Optimistic updates, `If-Match`/409 handling, toasts.
13. Audit log endpoint and settings screen.
14. Playwright flows (invite → accept → create issue; guest isolation; stale edit), and hardening.

Each PR description states: what changed, how it was tested, anything deferred. Keep PRs under about 800 changed
lines; split if larger.
