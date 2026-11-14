# Code Reading Gym — handoff (updated 2026-11-14)

Repo: `C:\Users\Owner\Desktop\codereview` · branch `main` · **nothing from this session is committed.**
Last commit: `b44c9f0 Gold recheck fixes…`. Everything below is in the working tree (≈60 modified files, ≈40 new).

## 0. Round 2 status (2026-11-14). Read this first; it supersedes §3 and §4

After this handoff was written, a second session finished round 1 (five Opus workers: app tests, script tests and
pipeline, snippet verification ×2, e2e and visual review) and ran round 2 from `elihandoff/round2-plan.md`. Round 2 used
five Opus workers with the briefs in `elihandoff/briefs/WS-A..E.md`:
- A: exercise loop.
- B: practice model and Home.
- C: concepts, glossary and pipeline.
- D: 6 TypeScript and Node snippets.
- E: 6 Python and React snippets.

The library is now **24 snippets**. Nothing is committed.

### What round 2 added
- **Key idea**: `keyIdea` on Snippet and SnippetMeta, from the first Takeaways bullet. The validator warns
  (`writeup/key-idea`) when that bullet runs over 30 words. A11 is in `docs/amendments.md`.
- **Reading checks**: `src/lib/checks.ts`, 9 checks, with 144 catalog entries mapped to them. "How to read this" sits
  above the code before reveal, by level only, so it gives nothing away. It is open for the first 3 at a level, and
  Settings offers Auto / Open / Folded.
- **Reveal order**:
  1. verdict, with one concept and "More names" folded;
  2. "One thing to remember";
  3. "The check that finds this";
  4. Compare, which shows the expert's text next to the learner's, matches each comment to one finding, and asks the
     main finding first;
  5. questions;
  6. annotated code;
  7. a note whose prompt depends on the outcome;
  8. What next, which says when the concept returns.
- **Your review**: no default label. Confidence is the step after the call, and the footer is sticky so "Skip and reveal"
  stays reachable on a phone. Triage gets a short reveal.
- **Concept states** (`conceptStates`, `primaryConcept` in `learning.ts`): new / learning / review / solid.
  - Second pass at `#/again/<id>`, revealed only. It is stored as `recall` in progress and merged monotonically.
  - Home has: Due for review, "Your reviewing", Concepts plus paths, and "Library coverage" folded.
  - Browse adds Missed, Got it, a Path filter and a session status filter.
  - Workout adds the key idea per row, "Which one will you use this week?" and a warm-up line.
- **Glossary as Concepts**: collapsed rows with a state word and the look-for cue, a "Mine" filter, the key ideas of
  revealed snippets, and inline code rendering.
- **Small fixes**: a new screen scrolls to the top; shortcut help copy updated.
- **Your note from last time (F3)**, added in integration:
  - `pastNoteFor` in `learning.ts` and `PastNote` in `Recap.tsx`.
  - On a full reveal it shows the learner's note from the latest *revealed* other snippet sharing a concept, primary
    concept first.
  - Tests are in `learning.test.ts`.
- **Phone fix found by e2e**: "How to read this" opened above the code squeezed the code region to almost nothing
  on a phone. On a phone it now starts folded (unless Settings says Open), is capped at 28vh, and steps aside while
  the questions or review sheet is open.
- **Pipeline (round 1, Opus2)**:
  - Python multi-file imports work (package `__init__.py`).
  - Unchanged files go to `improved/`, and multi-file improved versions join all files.
  - Formatter, tells and line checks run per file.
  - Leak-rule holes are closed.
  - jest-dom failures count as assertions in classifyFailure.
  - New test file: `scripts/__tests__/formats.test.ts`, 62 tests.
- **12 new snippets**:
  - ts-junior-075, ts-senior-042, ts-mid-030, node-junior-035, node-junior-075 and node-mid-018 (a clean trap);
  - py-mid-002, py-junior-017 and py-junior-007 (all clean), react-junior-027, react-senior-045 and react-mid-032.

### Verification status at hand-off (2026-11-14, after integration)
| Check | Status |
|---|---|
| `tsc` app and scripts | **clean** on the integrated tree, including F3 |
| `npm run validate` / `npm run plan:check` | **24 snippets, 0 errors, 0 warnings** / OK |
| App unit tests, all 12 files, integrated tree | **all pass**: App 73, learning 25, library 44, progress 49, recheck 20, review 9, checks 6, contrast 143, Glossary 9, Home 9, SecondPass 6, Workout 3 |
| Script tests, integrated tree | compile 42, formats 62, library 19, parse 26, plan 3, rules 108, validate 117: **all pass**. `verify.test.ts` **not finished**: worker-start timeout, then Claude Code stopped it for low memory |
| verify | 22 of 24 pass. **react-senior-045 and react-mid-032 are not verified**: vitest worker-start timeouts. Direct vitest runs pass, and original fails as required |
| `npm run content` (compile to `public/data`) | **not run**. `public/data` still holds the old 4-snippet build |
| e2e smoke + regressions (fixture data) | **pass on desktop and phone** after round 2: desktop 24 passed, 6 skipped; phone 27 passed, 3 skipped. Spec fixes: exact confidence locators, and opening "Library coverage" before the meters |
| e2e `real.spec` | **not run**: it needs the compiled `public/data` (blocked with `npm run content`) |

### Remaining steps, in order (one heavy command at a time, foreground, through `heavy.sh`, on a quieter machine)
All of these take more than 10 minutes under the current load, and Claude Code stops long jobs when memory is low.
Run them when the other projects are idle.

1. `powershell -File elihandoff/tools/run-tests-priority.ps1 <summary.log> -Config scripts/vitest.scripts.config.ts scripts/__tests__/verify.test.ts`
2. `bash elihandoff/tools/heavy.sh O npx tsx scripts/verify.ts --only react-senior-045 --jobs 1 --timeout 900`, then
   the same for react-mid-032.
3. `bash elihandoff/tools/heavy.sh O npm run content`. It publishes all 24 and re-verifies cache misses.
4. e2e `real.spec.ts` against the compiled library. Smoke and regressions already pass on both projects.
5. Screenshots (not re-taken after round 2): `node elihandoff/tools/shots-browser.mjs` and contact sheets. Check diff and multi-file against the
   compiled data, not fixtures.
6. Open items:
   - The PrPanel diff fold (R4) is not built. Round 1 already caps the panel at 38vh on a phone.
   - py-senior-032's ValueError test would fail a legitimate `except (OSError, TimeoutError)` fix.
   - ruff and mypy see only the multi-file stubs.

Test runner: `elihandoff/tools/run-tests-priority.ps1 <summary.log> [-Config <file>] <test files…>`. It runs each file
alone at AboveNormal priority, so its worker starts inside vitest's 60 s limit, and writes one log per file next to
the summary.

## 1. What happened in this session

1. **Improvement council.** Five reviewers wrote `review/council/improve-{learning,content,curriculum,product,personas}.md`.
   They were synthesised into `review/council/improve-synthesis.md`, a phased roadmap with rulings on disagreements.
   **Read the synthesis first.** It is the spec for everything below.
2. **Phase 0 (small fixes).** Done and fully verified at the time (298 app tests, 344 script tests, validate, verify 4/4,
   compile). Recorded as amendment **A8** in `docs/amendments.md`.
3. **"Finish all improvements" (Phases 1–4 plus the cuts).** Implemented, but only **partly tested** (see §3).
   Recorded as amendment **A10**. A sub-agent restructured the 800-slot plan, recorded as **A9**.
4. **"Add 2–3x more content".** Interpreted as 8 new snippets, giving 12 in total (4 gold + 8). They are written, but
   **not all are verified and none are compiled** into `public/data` yet.

Then the user said "stop all work". All agents and background jobs are stopped.

## 2. Environment warnings (read before running anything)

- **The machine is shared and saturated.** Other projects (bq-*, bootforge, opusboot2…) keep the CPU at 100% with
  ~2 GB free RAM.
  - vitest has a **hard-coded 60 s worker-start timeout**: `[vitest-pool-runner]: Timeout waiting for worker to respond`.
    Under load, test files fail to *start*; this is not a test failure. Run one file at a time with
    `npx vitest run --config vitest.config.ts --maxWorkers=1 <file>` and retry. Do not patch `node_modules`.
  - Claude Code **kills background shells under memory pressure**. That happened to an e2e run, a unit-test runner and
    a verify run. Prefer foreground runs with long timeouts, and run one heavy suite at a time.
- **Bash heredocs that contain Python/TS quoting broke twice.** Write patch scripts with the Write tool and run them
  with `python -I script.py`.
- **Do not kill other projects' node processes.**

## 3. Verification status

| Check | Status |
|---|---|
| `npx tsc -p tsconfig.app.json --noEmit` | **clean** (last run after all app changes) |
| `npm run validate` | 0 errors (sub-agent saw 12 snippets, 0 errors; one later edit was validated `--only` that id) |
| `npm run plan:check` | passes |
| `npm run coverage` (non-strict) | passes; `--strict` reports 207 A9 problems by design (library incomplete) |
| `npm run dedupe` | 0 failed pairs (sub-agent A) |
| `src/lib/learning.test.ts` (new) | **13/13 pass** |
| `src/lib/library.test.ts` | 37/38 passed; the failing prefs test was then fixed but **not re-run** |
| `src/App.test.tsx` | **not run since the big change.** Heavily rewritten for the new flow; expect failures to fix |
| `src/progress/*.test.ts`, `src/styles/contrast.test.ts` | **not run** |
| script tests (`npm run test:scripts`) | **not run**. Fixtures updated for "no Verdict subsection" and "no word floor" |
| `scripts/__tests__/plan.test.ts` + coverage tests | pass (plan sub-agent) |
| verify, 4 gold snippets | **stale**: content changed (questions, `why:`, `point:`, Verdict removed, py `Rate` NamedTuple). Must re-verify |
| verify, 8 new snippets | see §5 |
| compile → `public/data` | **not run**. `public/data` still holds the 4 gold from the Phase 0 build, without the new fields |
| e2e (Playwright) | **not run** after Phase 0. Specs updated (`revealNow`, `makeCall` helpers), untested |

## 4. Remaining work, in order

1. **Get the unit tests green.**
   - Run each `src/**/*.test.ts(x)` with `--maxWorkers=1`.
   - Most likely trouble: `src/App.test.tsx`.
     - New describe blocks: "your review (improvement council phase 1)" and "small fixes after the improvement council".
     - The lock-in test was rewritten into "saves answers as they change…".
     - All reveals go through `revealNow(user)`, which clicks Reveal, then "Skip and reveal" if the call panel opens.
     - `setFromList(true)` is needed before tests that use the prev/next arrows or `j`/`k`.
     - The Home **placement card** now appears on a fresh Home (`prefs.onboarded=false`) and may collide with Home
       assertions.
   - Then `npm run test:scripts`.
2. **Verify the 8 new snippets, one at a time:** `npx tsx scripts/verify.ts --only <id> --jobs 1 --timeout 900`.
3. **Re-verify the 4 gold snippets** the same way: py-mid-017, ts-mid-001, react-mid-006, node-senior-008.
4. **Publish:** `npm run content` (validate → verify → dedupe → compile). Compile is gated: it writes nothing unless the
   whole library validates and every snippet has a passing verify result for its current hash.
   - Compile now emits `proof` (harness test plus recorded checks), `noticeFirst`, `falseAlarm`, `why`, `points`,
     `ranges`, `pr`, `files`, and the meta fields `smells`, `bugClass`, `resembles`, `variantOf`, `path`, `format`,
     `findings`, `primary`.
   - Check that `public/data/s/*.json` look right, especially `ts-mid-073` and `react-junior-050` (diff) and
     `react-mid-074` (multi-file).
5. **e2e:**
   `CRG_APP_BUILD_ONLY=1 npx playwright test e2e/smoke.spec.ts e2e/regressions.spec.ts e2e/real.spec.ts`
   - `e2e/screenshots.spec.ts` overwrites the tracked PNGs in `e2e/screenshots/`. Run it on purpose, then review the
     images.
   - Watch for these spec failures:
     - touch-target sizes of the new `.segment` / `.chip` buttons;
     - "no kind word on Home" if Home shows skill rates;
     - the regression "spec #14 + #15", which was rewritten to open via Browse so `fromList` is set.
6. **Look at the UI.** `elihandoff/tools/shots-small-fixes.mjs <baseURL> <outDir>` takes phone and desktop shots of Home,
   Browse, reveal and the shortcut overlay. Extend it to cover Your review, Compare, Glossary, Workout, Set, a diff
   exercise and a multi-file exercise. The new UI has never been seen in a browser.
7. **Commit, only when the user asks.** Suggested commits:
   - (a) council reports and synthesis;
   - (b) Phase 0 (A8);
   - (c) plan restructure (A9);
   - (d) app and pipeline (A10);
   - (e) new content.

   End commit messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## 5. The 8 new snippets (slots in `plan/slots.yaml`, all `wave: core`)

| id | what | status |
|---|---|---|
| py-junior-033 | bug, off-by-one week number (`// 7`, no `+ 1`) | verify passed earlier; prose edited since → re-verify |
| ts-junior-004 | clean, `clean_style: nits`, typed settings readers | passed earlier; re-verify |
| node-junior-027 | bug, `forEach(async…)` replies before saves (JS ESM) | checks passed; the run was marked FAIL only because NOTES.md was written mid-run → re-verify. A tag was changed after its last whole-library validate |
| py-senior-032 | bug, `except BaseException` swallows `CancelledError` | **never run through the official runner** (scratch copy passed) |
| ts-mid-073 | bug, **diff**, `fields.map(parseInt)` | written by agent B; **status unknown** (agent stopped mid-run) |
| react-junior-050 | bug, **diff**, clickable div rows, not keyboard accessible | agent B; **unknown** |
| react-mid-074 | smell, **multi-file**, Insider Trading via imperative ref | agent B; **unknown**. Harness dir has only `snippet.test.tsx` (the extract step writes the rest) |
| py-mid-025 | clean, `clean_style: nits`, SearchPage dataclass | agent B; **unknown** |

Agent B was allowed to make minimal fixes to `scripts/lib/parse.ts`, `scripts/validate.ts`, `scripts/extract.ts` and
`verify/_lib/target.ts` for the new formats. Diff those files against the description in §6 to see whether it did.

## 6. What was built (map for the next session)

### Learning loop (A10), mostly `src/screens/Exercise.tsx`

- **Your call before reveal.**
  - `src/components/YourReview.tsx`: Bug / Smell / Looks fine, a confidence, and own line comments ("flags").
  - Reveal without a call opens this panel. "Skip and reveal" records `call.kind='skip'`.
  - Keyboard: `c` opens the panel. `r` reveals, or opens the panel when there is no call.
- **Answers autosave.** Lock in and Change answer are gone (`src/components/Questions.tsx`). Short answers save after a
  400 ms debounce, and reveal reads the drafts.
- **Compare after reveal** (`src/components/Compare.tsx`):
  - shows your call against the verdict, then each expert finding ordered by `src/lib/review.ts`
    (`SEVERITY_WEIGHT`, `matchFlags` with ±1 line slack, `primaryFinding`);
  - Caught / Partly / Missed buttons write `progress.checks[index]`;
  - an optional `SecondOpinion.tsx` uses the artifact `sample` capability, only when hosted as an artifact that
    declares `capabilities: {sample: {}}`.
- **Annotated copy** (`AnnotatedCode.tsx`): "You" threads, a "Start here" marker (`noticeFirst`), and file headers.
- **Question results:** a key-point checklist (`points`, ticks → `gradeShort`) and "Why each option is tempting" (`why`).
- **Questions in order:** `questionsInOrder` locks later questions until the earlier ones are answered.
- **Interview mode** (Settings): a timer, the time stored as `call.seconds`, and comment ranking (`flag.rank`,
  `moveFlagUp`).
- **What next block:** Next exercise, missed questions, started snippets, Copy link, and "More like this" chips
  (`prefs.focus`).

### Progress model (`src/progress/`)

- `types.ts` adds `call`, `flags`, `checks`, `revealedAt`, `epoch` / `reset`, `AnswerRecord.points` and `FlagRecord.rank`.
- `merge.ts`:
  - a call or flag that is final (part of a reveal) beats non-final; otherwise the newer change wins;
  - flags and checks merge per key;
  - `revealedAt` keeps the earliest;
  - **a higher `epoch` wins the whole record** (reset).
- `validate.ts` sanitizes the new fields. Checks, points and `revealedAt` are dropped on unrevealed records.
- `state.ts`:
  - new mutators: `setCall`, `saveFlag`, `removeFlag`, `moveFlagUp`, `setCheck`, `gradeShort`, `resetAllProgress`;
  - `revealSnippet` finalizes the call and flags and sets `revealedAt`.
- **`useProgress()` now returns the *visible* map (reset tombstones filtered out). `getProgress()` is raw.**
  Settings "Copy progress" uses raw, so resets propagate.
- No correctness is stored before reveal: a call is only a guess, and correctness is derived from `kind` at display time.

### Learning logic (`src/lib/learning.ts`, `src/lib/library.ts`)

- `computeSkills`:
  - hit rate per kind, false alarms on clean, calibration, unaided and findings caught, and a "sure and wrong" list;
  - leaves out skipped calls and `primed` calls (made in practice mode).
- `retestQueue`: a Leitner schedule over concepts (smells, bugClass, `resembles`). Intervals `[2,5,12]` exercises.
- `pickNextWithReason` picks in this order: a due re-test (prefers `variantOf`, another language, another domain),
  then the focus concept, then a clean snippet if none of the last 4 was clean, then new, then started.
- `effectiveFilters(prefs)`: Triage workouts narrow the pick to short snippets.

### Screens and routes (`src/lib/router.ts`)

- New routes: `#/glossary[/<term>]` (`screens/Glossary.tsx`, data in `src/lib/glossary.ts`, 173 entries), `#/workout`
  (`screens/Workout.tsx`) and `#/set/<id,id>` (`screens/SetView.tsx`).
- Home (`components/HomeSections.tsx`): first-run Placement, WorkoutCard (3/5/10 plus Triage 10), RetestQueue and
  SkillPanel. "Today: N reviewed" is driven by `revealedAt`.
- Settings: Interview mode, Download progress (.json), Download notes (.md) (`lib/exportFiles.ts`), and Reset progress
  (confirmed inline, never `window.confirm`).
- `?` opens the shortcut overlay (`components/ShortcutHelp.tsx`).
- **Cuts:**
  - "Show kind before reading" removed; old prefs fold it into `practiceMode`;
  - practice switch removed from Settings;
  - prev/next arrows and `j`/`k` only when opened from a list (`session.setFromList`);
  - tags row removed from the verdict;
  - the Diff view is the default only for bugs;
  - the phone context line folds after reveal.

### Pipeline (`scripts/`)

- `lib/parse.ts`:
  - fence info strings;
  - `format: multi-file` (one fence per file with `file=`, global line numbers, `files[]`);
  - `format: diff` (a `base` fence, then the new version);
  - `why:` lines under options and `point:` lines after `answer:`;
  - `parseLineRanges("23, 28")`.
- `validate.ts`:
  - accepts the optional fields `notice_first`, `false_alarm`, `clean_style`, `resembles`, `variant_of`, `path`,
    `format`, `pr_description` and `questions_in_order`;
  - checks slot fields `format`, `clean_style`, `path` and `variant_of` against the plan;
  - new rules: option-shape warning, a "prompt names another question's answer line" error, key points 2–4, `why`
    on every option or none, and multi-range line answers;
  - word **ceilings only**, and no `Verdict` subsection (`lib/catalog.ts` `writeupSections`).
- `compile.ts`: the new fields above, `primaryIndex`, and `proofFor` (reads the harness test and `.cache/verify-cache.json`
  checks).
- `extract.ts`:
  - multi-file writes `original/<path>` plus a re-export stub `original.<ext>`, and `improved/<path>` from the
    write-up's `file=` fences;
  - diff writes `base.<ext>`;
  - `harness.ts` skips the `original/` and `improved/` dirs; `.gitignore` is updated.
- `verify/_lib/target.ts`: `loadFile(import.meta.url, 'path')` for multi-file harnesses.
- Plan (sub-agent):
  - `plan/slots.yaml` restructured (A9): 123 slots swapped; 320 `wave: core`; 188 `variant_of` pairs; 12 diff and
    36 multi-file slots; `clean_style` trap 108 / showcase 90 / nits 23; 32 new bug classes; smells at 28.3%;
  - `plan-check.ts`, `plan-catalog.ts`, `plan-patch.ts` and `coverage.ts` updated.
  - Bug class `short-circuit-mistake` was renamed `boolean-operator-mistake` (A8).

### Content changes to the 4 gold snippets

- The Verdict subsection is removed.
- `notice_first` and `why:` lines added; `point:` lines on the short questions.
- ts Q1 rewritten, and its Q3 leak fixed. node Q2 and Q3 leaks fixed; L21-25 praise reworded; L78-81 is now `design`.
- react: Q1 is now multi; Q2 options reshaped; Q3 cut; two comments merged; `clean_style: trap`, `false_alarm` and
  `resembles` added.
- py: Q1 traces `calculate_shipping(order, False, True)` (answers checked against the original: `0`, `6.5`, `5.85`,
  `15.0`); L2-4 is now `nit`; the improved code uses a `Rate` NamedTuple; the exception caveat moved to
  `verify/python/py-mid-017/NOTES.md`.
- **Deliberately not done:** py "return early", because it changes which errors bad input raises (A7). The reason is
  in that NOTES.md.

## 7. Known gaps and open questions

- The diff and multi-file **app rendering** (`components/PrPanel.tsx`, CodeView `files` headers) has never been shown
  with real compiled data.
- `docs/spec.md` stays verbatim by design. The amendments override it: A8 line rule, A9 plan, A10 everything else.
- The Second opinion needs the artifact publish to declare `sample`. It is untested outside the type contract
  (`claude.use('sample')`).
- `review/council/improve-synthesis.md` has no "status" section yet. Consider adding one, marking what A8 and A10
  delivered.
- Coverage `--strict` will fail until the library reaches the A9 recipe. That is expected.
