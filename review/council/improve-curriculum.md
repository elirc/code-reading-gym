# Improvement council: curriculum and library

Lens: what the library should contain and drop, and whether its shape is right. Counts come from `plan/slots.yaml`
(800 slots, council-1 patches applied), using scripts in the session scratchpad (`a1.mjs`–`a8.mjs`: distributions, keyword
probes over `brief` + `primary`, Jaccard near-duplicate pairs). Keyword counts were then checked by reading the matched briefs.
Where a probe was noisy (for example "label" hitting React a11y), the count below is the hand-checked one.
Things plan-a.md and plan-b.md already raised (build blockers, pairings, length predicting kind, specific duplicate pairs,
Python framework thinness) are not repeated except where they back up a structural point.

## Verdict

**The plan is very well built against its own formula, and the formula is the problem.** All twelve cells are identical copies:
every junior and mid cell is 27 bug / 27 smell / 21 clean with lengths 24/33/18, and every senior cell is 18/18/14 with 16/22/12.
Topic counts per cell are the spec's column times 3 or 2. Nothing in the plan reflects how often an issue actually shows up in
review in 2026, or how much a learner gets from seeing it a fifth time. Three consequences:

1. **Generic textbook material is over-supplied.** 217 of 288 smell slots lead with a general Fowler smell. Junior has 9
   "nests five levels deep" briefs, 27 vague-name briefs (`fn1`, `data2`, `getUsrCchEnt`), 12 Magic Literals and 15 Flag Arguments.
   There are 151 non-trap clean "showcases", many of them the same improved version a smell slot already shows.
2. **What reviewers spend their time on in 2026 is missing or at zero** (hand-checked counts): React accessibility 0;
   React 19 / server components / Suspense / actions 0; Unicode 0; SSRF 0 bugs; command injection 0; SQL NULL or join
   semantics 0; `fetch` without a `res.ok` check 0 bugs; API backward-compatibility about 2; Python asyncio 5 of 200;
   and nothing aimed at plausible-looking generated code, which is now a large share of what gets reviewed.
3. **The single-file, single-issue format can't carry the senior curriculum.** 32 slots (Shotgun Surgery 8, Divergent Change 8,
   Insider Trading 8, God Module 8) are about module boundaries and are planned as one file. There are 0 diff/PR exercises,
   0 multi-file, 0 "find all the issues" and 0 "which of two is better".

Only the 4 gold snippets exist, so changing the plan now costs plan edits, not content. **Recommendation: keep 800 as the
ceiling the learner asked for, but gate it (a 320-slot core first), swap about 125 low-yield slots for about 125 slots in the
gap families, and convert about 110 existing slots into four new formats.** Details below.

## Distribution tables

**Totals**

| Axis | Values |
| --- | --- |
| Kind | bug 288 (36%), smell 288 (36%), clean 224 (28%: 73 traps, 151 showcases) |
| Topic | refactoring 276, logic 144, errors 88, api-naming 84, security 60, testing 52, fundamentals 48, performance 48 |
| Length | short 256, medium 352, long 192. Long by kind: smell 92, clean 54, bug 46 |
| Questions | 480 (60%) |
| Senior open-ended | 26 of 200 (13%) |
| Topic × level | performance junior **0**; fundamentals senior 0; security junior 12 (3 per language) |
| Domains | 20 product domains; max inventory 52, min caching 21. No infra/CI, data-pipeline, admin tooling or LLM-feature domain |

**Cells are stamped** (every junior/mid row identical, every senior row identical):

| Cell | bug | smell | clean | trap | S | M | L |
| --- | --- | --- | --- | --- | --- | --- | --- |
| any language, junior or mid | 27 | 27 | 21 | 6–7 | 24 | 33 | 18 |
| any language, senior | 18 | 18 | 14 | 5–6 | 16 | 22 | 12 |

**Most repeated primaries** (all four languages):

| Primary | n | Primary | n |
| --- | --- | --- | --- |
| Mysterious Name | 16 | off-by-one | 13 |
| Duplicated Code | 16 | errors-as-null | 11 |
| Flag Argument | 15 | wrong-boundary | 10 |
| Global or Mutable Shared Data | 15 | swallowed-exception | 10 |
| Long Parameter List / Deep Nesting / Long Function | 13 each | secrets-in-code-or-logs | 10 |
| Magic Literals, Data Clumps, Feature Envy | 12 each | race-condition | 10 |
| Temporary Field, Primitive Obsession, Loops→Pipelines | 10 each | open-redirect | 7 |
| | | missing-await | 7 primaries (11 briefs mention a missing await) |

There are 56 bug classes; the top 10 take 97 of the 288 bug slots, and 17 classes have 3 slots or fewer.
Low-yield textbook smells (Refused Bequest, Insider Trading, Middle Man, Lazy Element, Temporary Field, Message Chains,
Comments as Deodorant, Data Clumps, Speculative Generality, Query/Modifier, Loops→Pipelines) are a primary in 81 smell slots.

**Template families** (same shape of brief under a different domain):

| Template | Slots |
| --- | --- |
| Vague or numbered names (`proc`, `tmp2`, `handle()/process2()`) | 27 briefs |
| Positional booleans / long tails `f(a, true, false, 3, …)` | 23 |
| "Nests N checks five or six levels deep" | 9 |
| "One 130–180-line function/component" | 12 |
| Pagination or page-count arithmetic | 16 |
| lat/lng/unit passed loose (Data Clumps, Primitive Obsession, haversine) | 9 |
| "Logs the password / token / whole request" | 7 |

**Gap check** (hand-checked counts; verdict = is it a real gap?)

| Candidate | Count now | Verdict |
| --- | --- | --- |
| Python asyncio | 5 of 200 Python (missing await, blocking call, CancelledError, early ack, one clean test) | **Gap.** FastAPI-era Python is async; no `create_task` without a reference, no `gather` semantics, no shared state across awaits, no TaskGroup clean |
| SQL / ORM | injection 5, N+1 6, transactions/rollback ~10, lost update 1 | **Partial.** N+1 and rollback are covered. **NULL semantics, LEFT JOIN turned inner, join fan-out double-counting, LIMIT without ORDER BY, check-then-insert without a unique constraint: 0** |
| Dates / time zones | timezone-date-math 6, DST 3, naive vs aware 1 | **Gap** for the most common real bug family: month-end arithmetic, `new Date('YYYY-MM-DD')` parsed as UTC, week-year |
| Money / floating point | float-money 6, plus rounding in ~9 briefs | Adequate; add minor-unit currencies (JPY) and JSON integer precision (2^53) |
| Unicode / i18n | **0** (`localeCompare` once) | **Gap.** Graphemes, normalization, casefolding, UTF-8 split across chunks, platform-default `open()` encoding |
| React accessibility | **0** | **Gap**, and testable: Testing Library role and name queries fail deterministically |
| React rendering performance | unnecessary-re-render 3, memoization 5, context value 1, unstable deps 2 | Adequate in count |
| React 19, server components, Suspense, actions | **0** | **Gap.** The spec pins "React 18+" and React 19 has been current since Dec 2024 |
| Node streams / backpressure | 5 backpressure, ~8 pipe/pipeline | Adequate |
| Graceful shutdown | 3 (all clean or Python) | **Gap** for a shutdown *bug* in Node |
| Observability / logging | logging is mostly "logs a secret" (7); metrics/tracing ~3; log levels 0 | **Gap**: request context lost across async (AsyncLocalStorage 0), log noise, unstructured errors |
| Config / secrets | env scattered 3, config everywhere 3, secrets 10, env "false" truthiness 2 | Secrets **over**-represented; the rest is fine |
| Supply chain / dependencies | 0 | **Reject as a family.** It is a manifest/lockfile review skill with no runnable harness; at most 2 slots, and only once a diff format exists |
| Idempotency / retries | retry classes 8, idempotency in 14 briefs | Adequate |
| API versioning / backward compatibility | ~2 (py-senior-029, ts-senior-048 clean) | **Gap**, best taught as diffs |
| Test smells | testing topic 52 (asserts-nothing 7, over-mocking 4, flaky 4) | Count fine; **tautological tests (the expected value recomputed with the same formula) 0**, order-dependent tests 0 |
| TS type-level | generics 6, branded 2, satisfies 2, conditional/mapped ~3, unsafe `as` 4, `any` 3 | Don't add puzzles. **Gap is "types that lie"**: lying type guards, `JSON.parse() as T`, unchecked index access, method bivariance |
| Generated "plausible but wrong" code | **0** | **Biggest gap.** See Add A1 |
| Library-contract misuse (`fetch` ok check, `requests` without timeout, `str.strip` as suffix removal) | ~1 (`fetch` res.ok: 0 bugs) | **Gap**, overlapping with the one above |
| Reading unfamiliar multi-file code | 0 (the schema has one code block) | **Gap** (format) |
| Reviewing diffs / PRs | 0 | **Gap** (format). It is the actual job |
| Legacy code | 9 React class slots, ~3 others | Fine in count; better served by a progressive series than by more slots |
| Junior performance | 0 by spec | **Gap**: `x in list` inside a loop is a junior finding |

## Remove

About 125 slots, chosen for low yield or near-duplication. IDs are suggestions; any slot in the same family can go instead.
Frozen gold slots (py-mid-017, ts-mid-001, react-mid-006, node-senior-008) are untouched. The 76 named IDs below were checked
against the plan: all exist, and none is gold. By kind they are 46 smell, 14 bug and 16 clean.

| # | Family | Remove | Keep | Why |
| --- | --- | --- | --- | --- |
| R1 | Cartoon names (Mysterious Name with `fn1`/`tmp2`/abbreviations) | py-junior-007, py-junior-039, py-junior-068, ts-junior-008, react-junior-020, react-junior-036, react-mid-036, node-junior-004, node-junior-049 (9) | the *misleading real-word* names: ts-junior-042, react-junior-065, node-junior-059, ts-junior-074, py-mid-033, ts-mid-059, node-mid-032 | Linters and assistants rarely produce `getUsrCchEnt` in 2026; names that lie are the real review finding. react-junior-020 also duplicates react-senior-016 (Jaccard 0.24) |
| R2 | Positional booleans / long parameter tails | py-junior-030, py-junior-054, ts-junior-015, ts-junior-048, react-mid-052, node-junior-012, node-junior-047, node-mid-025, node-mid-054 (9) | ~14 incl. py-mid-017 (gold), py-senior-029, react-mid-022, node-mid-036 | 24 slots of the same `f(x, true, false)` shape; after three or four the learner has it |
| R3 | "Nests N checks five deep" | py-junior-040, ts-junior-025, react-junior-039, node-junior-027 (4) | one per language: py-junior-005, ts-junior-047, react-junior-021, node-junior-018 | Same template; pairs at Jaccard 0.20–0.24 |
| R4 | Magic Literals | py-junior-061, ts-junior-001, ts-junior-032, react-junior-002, react-junior-040, node-junior-043 (6) | 6 | Spotted in one glance; low reading value per slot |
| R5 | Textbook Fowler at low yield | Temporary Field: py-mid-053, ts-mid-047, react-mid-056, node-mid-011, node-mid-059. Middle Man/Lazy Element: ts-mid-070, react-mid-059, node-senior-011. Refused Bequest: ts-senior-005. Loops→Pipelines: py-junior-031, ts-junior-026, react-junior-074, node-junior-011. Comments as Deodorant: py-junior-073, ts-junior-073 (15) | 2–5 of each | Inheritance is rare in modern TS/React/Node; loop-to-pipeline is mostly style; a comment on every line is one template, three times over |
| R6 | lat/lng Data Clumps | ts-mid-011, py-mid-073, node-mid-019 (3) | py-mid-010, ts-junior-036 | Nine geolocation-math slots; node-mid-019 duplicates py-mid-010 |
| R7 | Pagination arithmetic | react-junior-001, react-mid-072, node-junior-006, ts-junior-027 (4) | 12 | react-junior-001/node-junior-006 Jaccard 0.28; react-mid-072 duplicates py-junior-002 |
| R8 | Security rebalancing | open-redirect: react-junior-064, react-mid-004, react-senior-041. Secrets: react-junior-050, react-mid-011, node-junior-064, py-senior-044 (7) | open-redirect 4, secrets 6 | 7 open redirects against 0 SSRF; the freed slots go to Add A6 |
| R9 | Error-handling repeats | react-junior-060 (duplicates node-junior-010), react-junior-066, node-mid-064 (shape of py-mid-055) (3) | errors-as-null 9, swallowed 9 | Same mechanism under a different domain |
| R10 | Non-trap clean showcases that mirror a smell fix | Junior: py-junior-003, py-junior-009, py-junior-044, py-junior-064, ts-junior-004, ts-junior-045, ts-junior-049, ts-junior-059, ts-junior-063, react-junior-009, react-junior-043, react-junior-054, node-junior-030, node-junior-045, node-junior-051, node-junior-075 (16). Mid and senior: the same selector (`kind: clean, trap: false`, primary restating a refactoring cure such as guard clauses, options object, named constants or literal union), about 4 per cell → ~32 | ~100 showcases | Every smell and bug slot already ends in an improved version; a separate showcase of "guard clauses done well" adds little. Freed share partly goes to traps (Restructure S5) |
| R11 | Cross-language repeats of one mechanism (plan-b's list, beyond what council-1 fixed) | ts-mid-030 or react-mid-021 (late response wins), ts-senior-003 or node-senior-034 (read-await-write counter), ts-junior-038 or node-junior-017 (rethrow a string), py-mid-028 or node-mid-035 (retry without sleep), ts-mid-046 or ts-senior-020 (Map never evicts), py-senior-017 or node-senior-047 (memo keyed by raw query) (6) | the other of each pair | The A5 cross-language check passes them, but a learner doing all four languages sees the same lesson twice |

Total: about 9+9+4+6+15+3+4+7+3+48+6 ≈ **114**, plus about 10 more from R10's mid/senior selector at the reviewer's
discretion: **about 125**.

## Add

About 125 single-file slots in the current format (the slots freed above). Counts are junior/mid/senior per language.

| # | Family | py | ts | react | node | Total | Examples (all harnessable) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A1 | **Plausible but wrong** (new bug classes: `library-contract-misuse`, `comment-contradicts-code`, `over-defensive-fallback`; about 1 in 4 clean) | 3/3/2 | 3/3/2 | 3/3/2 | 3/3/2 | **32** | `requests.get` with no timeout in a worker; `name.strip(".csv")` used as suffix removal; `datetime.utcnow().timestamp()` read as local time; `json.dumps(default=str)` quietly changing a contract; `fetch` with no `res.ok` check; `useEffect(async …)`; `str.replace` only replacing the first match; `structuredClone` dropping class prototypes; `Promise.race` "timeout" that leaves the work running; `setTimeout` over 2^31−1 ms firing at once; a docstring promising inclusive bounds the code doesn't keep. Context lines can say "opened by a teammate using an assistant" on bug and clean alike, so provenance is not a tell |
| A2 | Python asyncio | 1/4/3 | | | | 8 | task created without a kept reference; `gather` failure leaves sibling tasks running; shared dict mutated across an `await`; semaphore-bounded fan-out (clean); TaskGroup (clean); `asyncio.timeout` around the wrong scope |
| A3 | Dates, numbers, Unicode | 2/1/0 | 1/2/1 | 1/1/0 | 1/1/1 | 12 + 6 Unicode = **18** | month-end `+1 month`; `new Date('2026-03-01')` displayed in local time; week-year vs calendar year; JPY minor units; JSON id above 2^53; grapheme-unsafe truncation; NFC normalisation for usernames; `toLowerCase` vs casefold/locale; a UTF-8 multibyte character split across stream chunks; `open()` without `encoding=` |
| A4 | React 19 / server components / Suspense / actions | | | 0/5/4 | | 9 | server action with no authorization check; server-only value passed to a client component's props; hydration mismatch from `Date.now()`/locale in render; `use()` on a promise created during render; sequential Suspense waterfall; `useOptimistic` with no rollback; `useActionState` pending state; clean: transition-wrapped filter |
| A5 | React accessibility | | | 3/3/2 | | 8 | clickable `div` with no keyboard path; icon button with no accessible name; focus not returned on dialog close; async status with no live region; error text not linked by `aria-describedby`; clean: a labelled form that role queries find |
| A6 | Security gaps (from R8) | 0/1/1 | 0/1/1 | 0/1/0 | 0/2/2 | 9 | SSRF through a user-supplied webhook URL; mass assignment (`**request.json` into the model, `req.body` spread); `child_process.exec` with interpolated input; JWT decoded but not verified, or no `exp` check; CORS reflecting the origin with credentials; ReDoS |
| A7 | SQL semantics (sqlite harness; complements N+1/injection) | 1/2/1 | 0/1/0 | | 1/2/1 | 9 | `WHERE status != 'x'` dropping NULLs; a LEFT JOIN filtered in WHERE; SUM over a join fan-out; `LIMIT/OFFSET` without a total `ORDER BY`; read-modify-write instead of `UPDATE … SET n = n - 1`; check-then-insert without a unique constraint |
| A8 | Node operations | | | | 1/3/3 | 7 | `server.close()` with keep-alive sockets on SIGTERM; request id lost across an async hop (no AsyncLocalStorage); an `'error'` event with no listener crashing the process; unbounded concurrency over `fetch`; log level/noise; clean: `AbortSignal.timeout` |
| A9 | API compatibility | 0/1/1 | 0/1/1 | | 0/1/1 | 6 | renamed JSON field with old clients; a new enum member breaking exhaustive consumers; a changed default; a queue payload change with old messages in flight (most move into the diff format, S3) |
| A10 | Test-code review | 0/1/0 | 1/0/1 | 0/1/0 | 0/1/1 | 6 | tautological test recomputing the expected value with the same formula; order-dependent tests sharing a fixture; snapshot standing in for an assertion; mocking the unit under test |
| A11 | TS "types that lie" | | 1/2/1 | | 0/1/0 | 5 | type guard returning `true` for a partial shape; `JSON.parse(x) as Order`; `record[key]` without `noUncheckedIndexedAccess`; method-parameter bivariance letting a narrower handler in |
| A12 | Junior performance | 1 | 1 | 1 | 1 | 4 | `in list` inside a loop; `Array.includes` inside `filter` over two large arrays; re-sorting in every render; `readFileSync` per request |
| A13 | Python data (pandas), optional | 0/2/1 | | | | 3 | many-to-many merge multiplying rows; `groupby` dropping NaN keys by default; row-wise `apply`. Pin the pandas version: copy-on-write changed chained-assignment behaviour, so check facts per version |
| | **Total** | | | | | **≈124** | |

Also add one domain to the pool: **ai-features** (prompt assembly, token budgets, streaming responses, tool-call parsing).
In 2026 most product codebases have this code, and it carries real review issues: retrieved text spliced into instructions,
unbounded spend, treating partial streamed JSON as complete, retrying a 429 with no backoff. Use it as a domain inside A1/A6/A8,
not as a topic.

## Restructure

**S1. Gate the 800: build a 320-slot core first.** Mark 320 slots `core: true` (about 27 per cell, covering every path in S2
at every level, all traps included) and build those in the main wave. Author the other 480 only after the learner has used the
core for 4–6 weeks, and point them at the concepts the learner actually missed. Arithmetic: 800 snippets × 8–12 minutes is
105–160 hours for one pass with no repetition, which is 7–10 months at 30 minutes a day. The first 300 will teach most of
what the library can teach; the last 300 mostly re-skin it (plan-a and plan-b both found the 026+ slots weaker and mostly copies).
Gating also caps the cost of the harness, review and fix pipeline if quality slips at scale. A tight 200–300 with spaced
re-testing would beat 800 read once. 800 with re-testing is better still, but only if the extra 500 are **deliberate variants**
of core concepts (same lesson, different mechanism, language and domain) and not new stamps. Add a `variant_of` field so the app's
spaced re-test (improve-learning #4) has siblings to draw from.

**S2. Keep junior/mid/senior as difficulty; add skill paths as an overlay.** Add one `path` field per slot. Suggested paths and
their sizes today: Async & concurrency 50, Data correctness (time, money, boundaries, equality) 57, Security reviewer 60,
Tests under review 52, Performance 48, React rendering & effects ~60, Types that lie 20, Failure & resilience (errors, retries,
partial writes) ~70, Design & refactoring ~230, API & compatibility ~8. Paths are what an engineer means when they say
"I want to get better at X"; levels are not. The overlay costs one field and a filter, and it shows the thin paths (Types 20, API 8)
better than any topic table. Target at least 40 per path after Add.

**S3. New formats: convert about 110 existing slots** (topic and issue kept, format changed; the schema needs `files[]` and
`diff` variants and the validator needs line references per file):

| Format | Slots | Take from |
| --- | --- | --- |
| **PR diff** ("review this change": a hunk with context, the base version available) | 48 (4 per cell) | A9 compatibility, refactors that silently change behaviour (exactly what council-1 found in the gold's own improved version, A3), secrets added to config, a migration plus its code. Most realistic task in the set |
| **Multi-file** (2–4 files, ≤300 lines total, tabbed viewer) | 32 | all 8 Shotgun Surgery, 8 Divergent Change, 8 Insider Trading, 8 God Module slots, which are cross-module by definition and currently faked inside one file |
| **Find all N** (2–4 independent issues, each harnessed) | 16 | long smells and long mid/senior bugs. Lifts the "exactly one primary issue" rule for this format only; real files have several |
| **Two implementations, which is better and when** | 12 | the senior open-ended and performance slots (premature memo vs missing memo, Map vs array, pipeline vs loop) |
| **Progressive series** (one codebase, 5 exercises) | 4 series × 5 = 20, one per language, mid/senior | same-domain slots already in a cell (for example node `job-queues`, react `cms-content`). Each exercise starts from the previous one's merged fix, which also covers "reading legacy code" and "code you have seen before" |

**S4. Smell share: 36% down to about 28–30%.** After Remove, smells fall to about 242. The A1 floor of 280 should go.
Smells are the hardest kind to verify objectively, the most subjective in review, and they saturate fastest. With Add (mostly
bugs, about a fifth clean), the library ends near **bug 44% / smell 30% / clean 25%**. That is deliberate: in 2026 the expensive
review misses are correctness, security and failure handling in code that already looks tidy. If the learner wants the spec's
balance kept, take the A1 adds out of the bug share and keep smells at about 32%; do not keep the R1–R5 stamps to hold it up.

**S5. Clean share: keep about 25%, change what it is made of.** Traps up from 73 to about 110 (at least 3 per 25 instead of 2),
showcases down from 151 to about 90. Add a third clean sub-type, **"approve with nits"**: correct code with only `nit` comments.
That is the most common real outcome of a review, and the plan has none, so the learner never practises not blocking.

**S6. No 5th language; SQL as a small cross-cutting family, not a track.** A 5th language adds 200 slots and a toolchain while
the four planned ones still have gaps. SQL is the exception worth making first-class *inside* Python and Node: 9 slots (A7)
plus up to 6 diff-format migrations. If a pure-SQL view is wanted, add `code.language: sql` within the python/node tracks
(harness via sqlite3) rather than a new `lang`.

**S7. Redefine the levels by reading demand, not by issue catalog.** Junior = one screen and the issue is visible in it;
mid = you trace state across functions or an await; senior = you need context the snippet only partly shows (contracts,
other callers, the diff's base). The current split puts textbook smells at junior and makes senior mostly "longer";
plan-a and plan-b flagged several senior slots at mid difficulty. Allow junior performance (A12) and senior fundamentals.

**S8. Caps by template, not just by name.** A1's cap of 11 primaries per smell per language is so loose that it never binds
(the actual maximum is 5). Add a plan-check rule against near-duplicate *mechanisms* (for example "nests N deep", "positional
booleans", "logs the whole request"): at most 2 per language. Track these as a `mechanism` slug alongside `primary`.

## Where I disagree with the spec/amendments

- **A1 (800, ungated).** The request is legitimate, but nothing in the plan checks it against reading time or diminishing
  returns. Keep 800 as the ceiling and gate it (S1).
- **A1's smell floor (at least 280, 35%).** It locks in the most saturating kind. Drop the floor; target about 28% (S4).
- **Spec: "exactly one primary bug".** Right for most slots, wrong as a universal rule. Real files carry several issues; allow
  "find all N" as a labelled format (S3).
- **Spec: performance junior = 0, fundamentals senior = 0.** Both are too rigid (S7, A12).
- **Spec: "React 18+" and "Node 20+".** React 19 has been current since December 2024 and its server components, actions,
  `use()` and Suspense patterns are where React review findings now live (A4). Node 20 reached end of life in April 2026,
  so the baseline should be Node 22 LTS or later. Python 3.11+ is still fine.
- **Spec domain pool.** Twenty product domains and no infra/CI, data-pipeline or LLM-feature domain. Add ai-features at least.
- **Spec: "at least 2 traps per 25".** Too few for calibration once showcases are trimmed; raise to 3 (S5).
- **Spec smell catalog.** It is Fowler's 2nd edition list plus a few idioms per language. It lacks the smells that matter more
  now: speculative wrappers around a single library call (it has Speculative Generality but the plan uses it for plugin systems),
  over-defensive fallbacks that hide failures, and comments that contradict the code. Add the latter two as bug classes (A1).
- **A4's catalog additions** were the right instinct (cures with no name); do the same for the A1 classes before writers start.
- **"No tells" vs provenance.** If A1 uses "written with an assistant" context, it must appear on clean slots too, or it becomes
  a tell.

## Top 10, ranked

1. Add the **plausible-but-wrong / library-contract** family: 32 slots, new bug classes (A1).
2. **Gate the 800**: build a 320-slot core first and author the rest from observed misses as `variant_of` siblings (S1).
3. **PR-diff format**, 48 slots converted (S3).
4. **Multi-file format** for the 32 cross-module smell slots (S3).
5. Fill **zero-count areas**: React a11y 8, React 19/RSC/Suspense 9, Unicode 6, SSRF/mass-assignment/command injection/JWT 9,
   SQL semantics 9 (A3–A7).
6. **Remove about 125 low-yield slots**: cartoon names, boolean tails, nesting templates, magic literals, textbook Fowler,
   showcase cleans that mirror a smell fix (R1–R11).
7. **Skill-path overlay** (`path` field), at least 40 per path (S2).
8. **Clean mix**: traps 73 → ~110, showcases 151 → ~90, add "approve with nits" (S5).
9. Python asyncio +8 and Node operations +7 (A2, A8).
10. Smell share down to ~28%, plus template caps in plan-check (S4, S8).
