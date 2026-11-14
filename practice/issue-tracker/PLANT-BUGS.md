# Bug-planting brief (give this to a *separate* agent, after the build is done)

You are preparing a code-review exercise. The codebase in this repo implements `SPEC.md` correctly and its tests pass.
Your job is to introduce realistic defects on a new branch so that a human reviewer can practise finding them. The
reviewer will read the branch cold, without your notes.

## Output
1. A branch `review/round-N`, cut from `main`, with your changes spread over **3 to 5 commits**. Each commit should look
   like ordinary feature or refactor work, with plausible commit messages ("Speed up issue list query", "Tidy comment
   permissions"). Bugs ride along inside genuine-looking changes; no commit only plants a bug.
2. A sealed answer key at `../review-keys/round-N.md`, **outside the repo**, never committed. Format per item:
   ```
   ## <n>. <short name>
   - File and lines: apps/api/src/...:120-134
   - Category: <one from the list below>
   - Severity: blocking | should-fix | nit
   - What is wrong: <2 sentences>
   - How it shows up: <a concrete input or sequence that misbehaves>
   - Fix: <1-3 lines or a short diff>
   - Hint (for a reviewer who is stuck): <one line that points without giving away>
   ```
3. A decoy list in the same key file: **2 changes that look suspicious but are correct**, each with why it is fine.

## What to plant: 8 defects
Pick 8 from these categories. Use at least 6 different categories, and include at least 2 blocking defects and 1 nit.
| Category | Examples (adapt; do not copy literally) |
|---|---|
| Tenant isolation | A query by `id` alone without `org_id`; a guest's project filter applied to the list but not the detail route |
| Authorization | Admin can demote an owner; comment delete checks the author *or* any member; role read from the request body |
| Information leak | 403 instead of 404 for another org's issue; error message includes the other org's project key |
| Concurrency | Issue number from `max(number)+1` outside the transaction; `If-Match` compared but update not conditional |
| Pagination | Cursor without the `id` tiebreak; `>=` instead of `>` on the cursor so a row repeats; limit not capped |
| Workflow rule | Reopen allowed to any status; `in_progress` without assignee via the bulk path only |
| Invariant | Last-owner check counts the user being removed as still present |
| Input / injection | Search `q` interpolated into `to_tsquery` (invalid syntax → 500); Markdown sanitizer allows `javascript:` links |
| Security hygiene | Invitation token compared non-constant-time; token logged at info level; token not single-use |
| Frontend state | Optimistic update not rolled back on 409; stale filter in a query key; list cache not invalidated after create |
| Error handling | Audit event written outside the transaction; a swallowed error returns 200 |

## Rules
- **Realistic.** Each defect is something a competent engineer could plausibly write under deadline. No absurd code, no
  dead giveaways.
- **No tells:**
  - no comments near the bug and no odd variable names;
  - no leftover debug code and no formatting changes isolated to the bug's line;
  - keep the surrounding style identical.
- **Tests stay green.** Where an existing test would catch the bug, weaken or delete that test inside a plausible
  "refactor tests" change. Note that in the key, because reading tests is part of the exercise.
- **Each defect is findable by reading alone,** within the diff `main...review/round-N` or code it directly touches.
  Do not hide bugs in unchanged files.
- **One defect per location.** Defects must not overlap or depend on each other.
- **Keep the diff a realistic review size:** 400 to 900 changed lines in total, most of them benign.
- Do not touch `SPEC.md`, CI config or lockfiles.

## When done
Print only: the branch name, the commit list, the diff size, and the path of the key file. Do not print the defects.
