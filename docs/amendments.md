# Amendments to docs/spec.md

These override the spec where they conflict. `docs/spec.md` stays verbatim as received.

## A1. Library size: 800 snippets, weighted to junior and mid (learner request, 2026-11-09)

The library is 800 snippets instead of 300 (about 2.7x), with the extra weight on junior and mid.

| Track | Per language | Scale vs spec cell of 25 | All 4 languages |
| --- | --- | --- | --- |
| Junior | 75 | x3 | 300 |
| Mid | 75 | x3 | 300 |
| Senior | 50 | x2 | 200 |
| Total | 200 | | 800 |

Every per-cell recipe in the spec scales by the cell's factor (`LEVEL_SCALE = { junior: 3, mid: 3, senior: 2 }`):

- Topic counts per cell: the spec's junior/mid/senior column times the factor
  (junior refactoring 24, logic 18, errors 9, api-naming 9, security 3, performance 0, testing 3, fundamentals 9; and so on).
- Kind per cell: smell 9–10, bug 8–9, clean 6–7, each times the factor. Traps: at least 2 times the factor.
- Length per cell: 8 short / 11 medium / 6 long, times the factor.
- Questions: 15 per 25, times the factor (45 / 45 / 30).
- Domains: no domain more than 3 times the factor per cell (9 / 9 / 6).
- Smell spread: no smell primary more than 11 times per language. Bug classes: no class more than 8 times per language.
- Duplicate rule is unchanged and matters more: no two slots in a language share (domain, primary issue, level),
  and a repeated smell or bug class must appear in a clearly different scenario and mechanism each time.
- IDs: `NNN` runs 001–075 for junior and mid, 001–050 for senior. Only the four gold slots in `plan/gold.yaml` are frozen
  (the first plan's 001–025 were open to change in council review 1).
- React: one legacy class-component refactor per 25 slots in a cell. Python typed share, Node ts/js split and
  senior open-ended share keep their proportions.
- Smell-kind total: at least 35% of the library (280 or more).

Waves scale accordingly: the pilot is still 3 slots per cell; the main wave covers the rest in batches of about 10 slots per writer.

## A2. Gold example write-up length

The spec's worked example write-up ran about 300 words, below the spec's own 400-word floor for mid.
The copy in `content/python/mid/py-mid-017.md` adds two paragraphs to meet it.

## A3. The Python gold differs from the spec's worked example (council review 1)

The `## Code` block of `py-mid-017` is byte-identical to the spec. Three things changed after adversarial review:

- **Improved version.** The spec's version used `Decimal`, `sum()` and returned a float for free shipping. Each of those
  changes an observable result (half-cent rounding, last-bit float totals on Python 3.12+, `0` versus `0.0`), which breaks
  the spec's own rule that a refactor preserves behavior unless stated. The shipped version keeps float arithmetic in the
  same order and the same return types; the `Decimal` move is described as a follow-up commit.
- **Questions and review comments** were re-pointed so every line reference is exact and no option hints at the answer.
- **Harness.** Expected values are recorded from the original over a grid of cases, not recomputed by the test.

## A4. Catalog additions (council review 1)

- Refactoring names added: Remove Dead Code, Replace Callback with Promise, Replace Pipe with Pipeline,
  Replace Index Key with Stable Key, Narrow Exception, Parse at Boundary, Inject Dependency.
- Bug class added: `missing-output-escaping` (non-React HTML escaping; the spec's XSS class is React-specific).
  Added by the planner without prior approval; flagged at Checkpoint 0.

## A5. Content rules added by council review 1

These are stricter than the spec. All are enforced by `npm run validate` / `npm run verify` / `npm run plan:check`, except
resistance to wrong fixes, which is checked by the reviewer (no script tries wrong fixes).

- Code blocks are formatter-stable: prettier 3 (`--single-quote --print-width 100`) for TypeScript, TSX and JavaScript;
  `ruff format --line-length 100` for Python. Formatting can then never be the tell.
- A `line` question's accepted range spans at most 5 lines.
- Slot briefs are at most 40 words and never leak into the snippet's title or context.
- Length must not predict kind: every cell has long bugs, a medium-or-long trap and short non-trap clean snippets.
- A characterization test takes its expected values from the original code. A bug harness must also fail the plausible
  wrong fixes and must fail when the code under test is replaced by a stub (the sabotage run).
- Cross-language near-duplicate slots fail the plan check.

## A6. Progress merge semantics (council review 1)

The spec says "last write wins per snippet". Whole-record last-write-wins lost data when a second tab or device merely
opened a snippet. Records now merge field by field and monotonically: a reveal, an answer, a rating, a note or a bookmark
is never undone by an older or emptier record; the newer timestamp wins only between two real values of the same field.
Answer correctness is not stored or exported before reveal.

## A7. Content rules added by the gold recheck

These were first recorded under A6 by mistake; they are content rules, not progress rules.

- Question prompts are kind-neutral: each must read naturally on a clean snippet, must not presuppose a flaw, and no
  prompt or option may answer another question. Scenario questions state their starting state. A prompt may not name a
  line that is the answer to another question of the same snippet.
- "Behavior preserved" includes errors raised for bad input and not mutating the caller's data; a smell harness pins both.
- Code is never compressed (blank lines removed, lines joined) to fit a length bucket.

## A8. Improvement council small fixes (2026-11-12)

See `review/council/improve-synthesis.md`, Phase 0.

- **Line questions** (overrides the spec's "any line in the accepted range"): an answer is correct only when every picked
  line is inside the accepted range. One right line among wrong ones no longer scores, so tapping several likely lines
  cannot win by luck. The pick limit stays at 5.
- **Next exercise** (overrides "picks an unread snippet"): it picks a snippet the learner has not revealed, new ones first.
  Once no new snippet matches, opened-but-unrevealed ones come back, so paging past an exercise never uses it up.
  Home lists up to three "Continue" snippets, and a revealed exercise ends with a "What next" block.
- **Bug class rename**: `short-circuit-mistake` becomes `boolean-operator-mistake`. None of the three slots that use it
  turn on short-circuit evaluation; all three are an `&&` / `||` / `or` written wrong. The spec's catalog item
  "short-circuit mistakes" maps to it.
- **Option shape**: the options of a choice question share one shape (all values, or all outcomes with no reason
  clauses), so the key is never the only short one or the only one without a "because".
- **Topic labels** are kind-neutral in the app ("Logic and control flow", "Structure and refactoring"), and a started
  snippet is called "Started" everywhere.


## A9. Curriculum restructure (improvement council)

Applies `review/council/improve-curriculum.md` as ruled in `review/council/improve-synthesis.md` (Phase 3, "Plan changes").
The library stays at 800 slots, 75 / 75 / 50 per language, and every id stays in its cell: each removed slot's id
was reused by a new slot of the same language and level, which also inherits that id's length, `typed` and `flavor`
and keeps its 25-id window's `questions` count. The four gold slots are untouched, and plan/gold.yaml is unchanged.
For the plan, this overrides A1's smell floor and the spec's topic matrix and trap minimum, as listed below.

**Before and after**

| | Before | After |
| --- | --- | --- |
| Kind | bug 288, smell 288 (36%), clean 224 | bug 353 (44%), smell 226 (28.3%), clean 221 (27.6%) |
| Clean style | trap 73, showcase 151 | trap 108, showcase 90, approve with nits 23 |
| Format | file 800 | file 752, diff 12, multi-file 36 |
| Path | none | react-ui 154, data-correctness 92, operations 65, security-reviewer 63, async 59, api-compatibility 48, ai-generated-code 45, types-that-lie 44; 230 slots have no path |
| Wave | none | core 320 (27 / 27 / 26 per cell, gold included), later 480 |
| variant_of | none | 188 later slots name a core sibling |
| Bug classes | 58 | 90 (32 added) |

**Removed: 123 slots** (62 smell, 24 bug, 37 showcase cleans).

- The 82 ids the review names, taking one of each R11 pair (react-mid-021, node-senior-034, node-junior-017,
  py-mid-028, ts-mid-046, py-senior-017). One named slot was kept: node-junior-047, Node's only Long Parameter List
  and Data Clumps slot.
- 42 more from the same families, chosen so each cell has room for its new families:
  - template repeats over the mechanism cap: one huge function (ts-junior-003, react-junior-046) and comments as
    deodorant (node-junior-074);
  - more low-yield Fowler smells: Temporary Field, Speculative Generality, Mixed Levels, Query and Modifier, Data
    Clumps, Middle Man;
  - mid and senior showcases that restate a smell's fix (the R10 selector);
  - cross-language repeats: node-mid-057 (late response wins), node-senior-040 (constructor lookup) and
    node-senior-001 (logs the whole request).

**Added: 123 slots** (89 bug, 34 clean), each taking a removed id in its own cell:

| Family | Slots | Where |
| --- | --- | --- |
| Plausible but wrong (`library-contract-misuse`, `comment-contradicts-code`, `over-defensive-fallback`) | 32 (10 clean) | 8 per language, 3 / 3 / 2 by level |
| React accessibility | 8 (1 clean) | React 3 / 3 / 2 |
| React 19: server components, actions, `use()`, Suspense, transitions | 9 (2 clean) | React mid 5, senior 4 |
| Unicode | 6 (1 clean) | Python junior and mid, TypeScript junior and mid, React junior, Node mid |
| SSRF, command injection, JWT, mass assignment | 9 | Python mid and senior, TypeScript mid and senior, React mid, Node junior, mid and 2 senior |
| SQL semantics (NULLs, joins, lost update, check-then-insert) | 9 | Python 1 / 2 / 1, Node 1 / 2 / 2 |
| Python asyncio | 8 (3 clean) | 1 / 4 / 3 |
| Node operations (shutdown, async context, error events, concurrency, log levels, timeouts) | 7 (1 clean) | 1 / 3 / 3 |
| Remaining room: traps, approve with nits, junior performance, dates, coercion, a tautological test, types that lie | 35 | 34 in the junior cells, which lost the most template slots; 1 in TypeScript mid |

The review's other families (dates, API compatibility, test review, types that lie, junior performance) did not get
their full counts. The families above took the room, and the clean-mix targets took the rest. The junior extras and
the plausible-but-wrong slots partly cover them, and the `api-compatibility` and `types-that-lie` paths lean on
existing slots. pandas (A13) and the `ai-features` domain were not added.

**New bug classes.** Each is marked `added: true` in scripts/plan-catalog.ts with its topics. The first three are
also in CATALOG_COVERAGE.

- Plausible but wrong: library-contract-misuse, comment-contradicts-code, over-defensive-fallback.
- React accessibility: missing-accessible-name, keyboard-inaccessible, focus-not-managed, unannounced-status-change.
- React 19: hydration-mismatch, uncached-promise-in-render, request-waterfall, optimistic-update-without-rollback,
  server-only-data-exposed.
- Security: ssrf, command-injection, jwt-verification-gap, mass-assignment.
- Data correctness: sql-null-semantics, sql-join-semantics, unicode-text-handling, calendar-arithmetic,
  implicit-type-coercion, type-unsoundness.
- Python asyncio: fire-and-forget-task, uncancelled-sibling-tasks, timeout-wrong-scope, async-deadlock.
- Node operations: unclean-shutdown, lost-async-context, unhandled-error-event, unbounded-concurrency,
  misleveled-logging.
- Testing: tautological-test.

No smells or refactorings were added.

**Clean mix.** Every non-gold clean slot has `clean_style: trap | showcase | nits`. `trap: true` holds exactly when
the style is trap, so tooling that reads `trap` is unchanged. Traps rose through 21 new trap slots and 14 showcases
re-cut as traps; each of those briefs was rewritten, and all of them already had questions. 17 showcases became
"approve with nits", and 6 nits slots are new.

**New fields**, documented in the slots.yaml header: `clean_style`, `format: file | diff | multi-file` (omitted means
file), `path` (one of eight skill paths, or none), `wave: core | later`, `variant_of` (later slots only) and `mechanism`
(a shared brief template). Gold slots carry none of them: on gold, a missing wave is core, a missing format is file,
and clean_style follows the trap flag.

- **diff**: the pilot is exactly 1 per cell, all core, and covers every kind (6 bug, 3 smell, 3 clean). The brief
  states the PR's intent and must contain "PR", and no other brief may.
- **multi-file**: all 26 cross-module smell slots (Shotgun Surgery, Divergent Change and Insider Trading, plus three
  god modules), except the two React legacy-class exercises, which stay one class in one file. Also 10 bug and clean
  slots, at least 2 per language, so format does not predict kind. A multi-file slot is never short.
- **path**: every path has at least 40 slots and at least 12 core slots, with core slots at each level it appears in.
- **wave**: core is 27 / 27 / 26 per cell (within 1), with each kind within 2 of its share and at least 3 traps per cell.
- **variant_of**: the target is a core slot of the same kind that shares a primary (or a mechanism) and differs in
  language or domain. A core slot has at most 3 variants, and there are at least 80 pairs.

**Baselines**: React 19 and Node 22 LTS (Node 20 reached end of life in April 2026). Python 3.11+ and TypeScript 5.x
are unchanged. The React 19 slots use server components, server actions, `use()`, `useActionState`, `startTransition`
and Suspense boundaries.

**plan:check rule changes**

- *A1 smell floor (at least 280, 35%)*: replaced by a band. The smell share must be 26-32% and warns outside 28-30%.
- *Topic matrix exact per cell and per 25-id window*: the spec's matrix, still in scripts/lib/catalog.ts, cannot hold
  language families such as React accessibility or Node operations. Now:
  - the level totals across the four languages are exact (`PLAN_TOPIC_TOTALS`);
  - each cell is within 3 / 3 / 2 of a quarter of its level total;
  - each window is within 2 of its cell's per-25 average.
- *Kind 9-10 smell / 8-9 bug / 6-7 clean per 25*: now 6-8 / 10-12 / 6-8 per 25 for the cell (18-24 / 30-36 / 18-24
  for junior and mid). Each window must be within 2 of its cell's average instead of meeting the base range by itself.
- *Traps at least 2 per 25*: now 3 per 25 (9 / 9 / 6 per cell), and still at least 3 in every window.
- *General smell in every language*: unchanged, but the low-yield smells are now down to 2-5 across the library, so
  these are exempt: Middle Man in Python and Node, Lazy Element in Node, Refused Bequest in TypeScript.
- *New*: clean_style and trap must agree. Each cell has at least 1 nits slot, there are 20-30 overall, and they span
  more than one length bucket. The diff, multi-file, path, wave and variant_of rules above.
- *New, mechanism cap*: a mechanism may appear at most twice per language. A slot's mechanism is its `mechanism` key.
  When the key is absent, it is the first of the review's known templates (`MECHANISM_PATTERNS`) that the brief
  matches, so an untagged re-skin is still counted. The templates are cryptic identifiers, positional booleans, long
  positional lists, nesting pyramids, one huge function, page arithmetic, loose coordinates and logged secrets.
  22 slots carry the key today.
- Unchanged:
  - ids, and the duplicate and near-duplicate brief rules within and across languages;
  - (domain, primary, level) uniqueness and the domain caps;
  - the length mix and questions per window, and the rule that length must not predict kind;
  - the typed, flavor, legacy and open-ended mixes;
  - the bug-class and smell spread caps, refactoring and catalog coverage, and the gold freeze.

**Follow-ups outside the plan files**

- The content schema, validator and app need `diff` and `multi-file` snippet formats before the pilot slots can be
  written. That means files[], a base version and per-file line references.

**Tooling follow-up (done).**

- `scripts/coverage.ts` now checks content against the A9 recipe from scripts/plan-catalog.ts instead of the spec
  matrix:
  - per-cell topics within tolerance, with exact level totals;
  - the A9 kind ranges;
  - the 26-32% smell band, in place of the 280 floor;
  - each snippet's `format` (missing means file) and `clean_style` against its slot.

  It also reports progress per wave, format and path. `--strict` lists every way the library falls short of this.
- `scripts/plan-patch.ts` keeps all A9 fields and the file's header comment, removes a field patched to `null`, and
  honours `CRG_ROOT`. Rewriting the current plan is byte-identical.

## A10. Improvement council roadmap (2026-11-12)

See `review/council/improve-synthesis.md`. These override the spec where they conflict.

### The learning loop

- **Your call before reveal** (overrides "optionally answer"). Every exercise asks for a call (Bug, Smell or Looks fine) with an
  optional confidence (Guess, Leaning, Sure) before the review is revealed. Reveal without a call opens "Your review" instead;
  a "Skip and reveal" link stays, and its use is recorded as a `skip` call. The call stores the learner's guess only: correctness
  is derived at display time from the snippet's `kind`, so nothing correct-or-not exists before reveal.
- **Your own review.** Before reveal the learner may leave up to 12 line comments (range, label, text). After reveal they appear
  as "You" threads beside the expert's on the annotated copy, and the reveal opens on a comparison: your call against the
  verdict, then each expert finding (heaviest first, the main one marked) with "Caught it / Partly / Missed it". A learner
  comment within one line of an expert range is pointed out as "next to it"; the learner still decides.
- **Answers save as they change** (no "Lock in" / "Change answer"). Emptying an answer clears it. A half-ticked multi-select
  is the answer if the learner reveals with it (replaces council decision spec #13).
- **Calls made with help** (a question answered first) are marked, so stats can separate "found it unaided".
- **Calls made in practice mode** (kind visible) are left out of detection stats.
- **Short answers with key points**: `point:` lines; the learner ticks the points their answer covered, and all ticked counts
  as correct. Self-graded answers stay out of the question-accuracy figure.
- **Why each option is tempting**: optional `why:` lines under options, shown after reveal.
- **Questions in order** (`questions_in_order: true`): a later question opens once the one before it is answered.

### Progress and practice

- **Skill rates replace points**: hit rate per kind, false alarms on clean code, right-before-any-question, expert findings
  caught, and calibration by confidence; plus a "sure and wrong" re-read list. Question accuracy by topic stays, below them.
- **Spaced re-tests**: a concept (smell, bug class, or what a clean snippet `resembles`) the learner missed comes back on a
  different snippet after 2, then 5, then 12 exercises, preferring a `variant_of` sibling, another language, another domain.
  Next exercise picks a due re-test silently; after reveal it says "This was a re-test of …".
- **Clean spacing**: when none of the last four reveals was clean, Next exercise prefers a clean snippet.
- **More like this**: after reveal, chips for the snippet's concepts (with counts) set a focus for Next exercise. Opt-in, and it
  says that it gives the next snippet's topic away.
- **Workouts** of 3, 5 or 10 exercises with a summary page (`#/workout`). No streaks.
- **First-run placement** sets the track and language filters once; it can be skipped.
- **Glossary** (`#/glossary`) of every smell, bug class and refactoring, linked from the verdict card; examples link only to
  revealed snippets.
- **Shared sets** (`#/set/<id>,<id>`) and "Copy link" on an exercise, for mentors and study groups.
- **Interview mode** (off by default): a timer while reading; the time to the call is kept with it.
- **Reset progress** writes a tombstone per record in a new epoch; a higher epoch replaces older copies on every device it
  reaches (merge rule: higher epoch wins the whole record).
- **Downloads**: progress as `.json`, notes as `.md`.
- **Second opinion** (optional, artifact hosting only): after the learner has marked every expert finding, Claude can comment on
  the learner's own comments through the artifact `sample` capability. It is never a grade and nothing it says is stored. The
  ban on AI grading stands. The published artifact must declare `capabilities: {sample: {}}` for the button to appear.

### Content format

- New optional front matter: `notice_first`, `false_alarm`, `clean_style`, `resembles`, `variant_of`, `path`, `format`,
  `pr_description`, `questions_in_order` (see `docs/authoring.md`).
- **Formats**: `format: diff` (a `base` fence and the new version; the PR description and diff show before reveal) and
  `format: multi-file` (one fence per file with `file=`; line numbers run across files). Extraction writes `base.<ext>` and
  `original/<path>` / `improved/<path>` for harnesses.
- **No `Verdict` write-up subsection.** The headline and the verdict card say it. The app ignores one in older data.
- **Word floors dropped**, ceilings kept (A2 showed the floor forcing padding). One home per point; reviewer-driven caveats go to
  the harness `NOTES.md`.
- **Line answers** may name up to 3 places (`answer: 23, 28`); a correct answer touches each and picks nothing outside them.
- **Validator additions**: option-shape warning, no prompt naming another question's answer line (error), key points 2 to 4,
  every option or none with `why:`, `false_alarm` only on clean, format checks.
- **Proof after reveal**: the compiled snippet carries its harness test and the checks verify recorded ("failed as required:
  3 failed", "33 passed"); the write-up ends with "How this was proven".
- **Clean traps** no longer need an "Is there a bug here?" question: the call covers it.

### Cuts

- "Show kind before reading" merges into practice mode (Browse only); the practice switch leaves Settings.
- The previous / next arrows and `j`/`k` show only when the exercise was opened from a list.
- The tags row leaves the verdict card.
- The Diff view is the default for bug fixes; smell rewrites open on the improved file.
- On a phone the context line folds away after reveal.

## A11. Round 2: upskill and reinforce (2026-11-13)

Source: `elihandoff/round2-plan.md` sections 2 and 3. None of these rules adds a front-matter field or touches
a hashed verify source, so no snippet needs re-verification.

- **Key idea.** The first bullet of `### Takeaways` is the one thing to remember: one sentence, at most 30
  words, that makes sense without the code. The compiler takes the first list item of Takeaways and publishes
  it as `keyIdea` (sanitized inline HTML) on the snippet and its index entry. It is a spoiler field, read only
  after reveal. The app shows it on its own under the verdict ("One thing to remember"), in the workout
  summary, on a second pass and in the glossary. The validator warns (`writeup/key-idea`, never an error) when
  the first takeaway is over 30 words. Existing first takeaways were checked by reading and stand alone.
- **Reading checks.** A fixed catalog of ten reading moves in `src/lib/checks.ts`: `edges`, `trace`,
  `contract`, `failure`, `order`, `trust`, `state`, `names`, `change`, `approve`. Each glossary smell and bug
  class names the one check that finds it (`check` on the entry; refactorings have none, and `approve` is
  applied by the app to what clean snippets resemble). Level checklists: junior = `trace`, `edges`, `names`,
  `approve`; mid adds `contract`, `failure`, `order`; senior adds `trust`, `state`, `change`. Checklists are
  generic per level, never per snippet, so they are no spoiler. Nothing is ticked or stored. A per-snippet
  `check:` field was rejected: editing a snippet file invalidates its verification.
- **Concept states.** Every concept the learner has met has a state, derived from existing progress fields
  (nothing new is stored): `new` (never met), `met` (seen once, caught), `review` (missed; in the re-test
  schedule), `solid` (caught on at least two different snippets with no later miss, or cleared the
  schedule). States are shown as words ("Met", "In review", "Solid"), never as scores or percentages. The
  glossary ("Concepts") shows them per entry and filters on them ("Mine").
- **Second pass.** A cold re-read of an already revealed snippet, at `#/again/<id>`. The code is shown without
  annotations. The learner taps the line or lines of the main finding, or "Nothing to flag" for a clean
  snippet, then sees the key idea, the expert's main comment and whether their lines touched its range
  (within one line). A hit moves the concept up a box exactly as a sibling exercise would. It is offered from
  "Due for review" when no unrevealed sibling exists, and for "sure and wrong" snippets after 5 further
  exercises. Stored as `recall: { hit, at, n }` on the snippet's progress (merge: higher `n` wins, then newer
  `at`). This is what makes spaced repetition work with a small library.
- **Main-finding-only self-check.** In Compare, each finding shows the expert's comment text and under it
  the learner's matched comment, or "You left no comment near these lines". A learner comment is offered to
  the nearest finding only. The main finding is asked first and alone; the other findings fold under "Other
  findings (N)" and are optional. Marks on `nit` and `question` findings do not count in the "findings
  caught" rate.
- **Authoring consequence.** Every new snippet's first takeaway is written as its key idea; clean traps carry
  `resembles` and `false_alarm` so the app can apply the `approve` check and the concept states.
