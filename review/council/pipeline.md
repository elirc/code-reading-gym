# Council review: content pipeline (adversarial)

Reviewer: pipeline adversary. Scope: `scripts/**`, `verify/_lib/*`, `verify/python/{crg.py,conftest.py,pytest.ini,ruff.toml,mypy.ini}`,
`verify/tsconfig.json`, `scripts/vitest.verify.config.ts`. Nothing under `scripts/ verify/ content/ src/ plan/ docs/` was edited.

All reproductions live under `.cache/council-pipeline/` (git-ignored):

| Path | What |
| --- | --- |
| `tools/attackA.ts` -> root `A/` | 27 snippets + harnesses, one verification cheat each |
| `tools/attackB.ts`, `attackB2.ts` -> `B/cases/*.md` | 212 + 6 validator mutations of the python gold (one file per case) |
| `tools/attackC.ts`, `mdProbe.ts`, `loopCompile.ts`, `timelimit.ts`, `contrastAll.ts` -> root `C/` | compile / HTML safety / determinism / contrast |
| `tools/attackD.ts`, `tools/dedupe-samples/` | dedupe measurements |
| `tools/buildE.ts`, `timeE.sh` -> root `E/` | 200-snippet synthetic library |
| `tools/attackF.ts` -> roots `F/*` | plan / coverage cross-checks, `content --only`, JS/TSX tell lints |
| `tools/buildSmall.ts` + `runG.sh` `runH.sh` `runI.sh` `runL.sh` `reactFlake.sh` | cache keys, concurrency, timeouts/orphans, tsc leakage, flake evidence |
| `P/verify/python/crg.py` | prototype of the "sabotage" loader recommended in finding 2 |
| `out/*.txt` | raw output of every run quoted below |

Scratch roots work for every script: `CRG_ROOT=<dir>` (or `--root`) is honored by validate, verify, extract, compile, dedupe,
coverage and content (`scripts/lib/paths.ts:12`). Tools (node_modules, `.venv`) always come from the repo. One caveat: a scratch
root must carry its own copies of `verify/_lib/` and `verify/python/{crg.py,conftest.py,pytest.ini}`; `sharedFile()` falls back to
the repo only for configs passed on a command line (`verify.ts:240`).

Environment caveat: the machine was saturated for the whole session (other council agents plus my own runs). Absolute timings are
upper bounds. The repo also moved under me (commit `7035802` rewrote the four golds at 21:37-21:50); the pipeline files under
review did not change (`validate.ts`, `verify.ts`, `compile.ts`, `dedupe.ts`, `coverage.ts`, `extract.ts`, `lib/*` except three
added refactoring names in `catalog.ts`). Scratch roots built before that commit hold the older golds; no finding depends on which.

Script tests: `npx vitest run --config scripts/vitest.scripts.config.ts` -> 5 files, 209 tests, all passed (134.7 s).

Severity: **blocker** = bad content reaches the learner or the gate reports green for something it did not check;
**major** = the gate is wrong or unusable at 800 snippets / 80 writers; **minor** = hygiene.

---

## Blockers

### 1. A bug harness counts as "reproduced" when the test fails for any reason, including the test's own mistakes

`scripts/verify.ts:123-137` (pytest) and `:165-173` (vitest). On `original`, a bug passes when at least one test fails and the
failure message does not start with one of a few names (`:86-87`: ImportError, NameError, ReferenceError, ...). Every other
exception, and any assertion, counts, wherever it was raised.

Run: `npx tsx .cache/council-pipeline/tools/attackA.ts && CRG_ROOT=.cache/council-pipeline/A npx tsx scripts/verify.ts --no-cache`
(output: `out/A-verify.txt`; all of these snippets also pass `validate`, apart from the missing plan):

| id | cheat | gate said |
| --- | --- | --- |
| `ts-mid-003` | **the original has no bug at all** (it is the fixed code); the "fixed" version only renames `isMuted`; the test calls the new name | `bug reproduced: 1 failed (0 by assertion, 1 by exception: TypeError: mod.isCurrentlyMuted is not a function)` -> ok |
| `py-mid-021` | test written against the fixed API only | `bug reproduced ... AttributeError: module 'crg_original_py_mid_021' has no attribute 'Order'` -> ok |
| `py-mid-031` | fixture forgot a key | `bug reproduced ... KeyError: 'items'` -> ok |
| `py-mid-022` | `if TARGET == "original": assert False` | `bug reproduced: 1 failed (1 by assertion)` -> ok |
| `ts-mid-002` | `if (process.env.CRG_TARGET === 'original') expect(true).toBe(false)`; target never loaded | ok |
| `ts-mid-007` | fixed version = original + one comment; test asserts `toBe(TARGET === 'original')` | ok (and `validate` passes: `kind/improved-identical` at `validate.ts:404` compares trimmed text only) |

Correctly stopped: a missing module inside the test body (`py-mid-023` ModuleNotFoundError, `ts-mid-004` "Cannot find module").

Minimal fix:
- Count a non-assertion failure only when the innermost stack frame is inside `original.<ext>` (the snippet raised it). pytest's
  junit `<failure>` body and vitest's `failureMessages[0]` both carry the stack. An exception raised from the test file is a
  harness error. Add `AttributeError` / `TypeError ... is not a function` raised in the test file to the harness-error set.
- Reject (or require a reviewed `harness.json` note for) a **bug** test file that mentions `TARGET` / `CRG_TARGET`: a bug fix
  rarely changes the API, and a label-dependent assertion is the cheat.
- `kind/improved-identical`: compare `normalizedTokens()` (dedupe's comment/whitespace-blind token stream), not trimmed text.
  `B/cases/improved-identical-plus-comment.md` and `...-whitespace-only-diff.md` both pass today.

### 2. Smell and clean harnesses pass without touching the published code, without asserting anything, or with the improved run skipped

`scripts/verify.ts:111-114`, `:160-163`: "must pass" only requires exit 0 and one passed test. Same run as above:

| id | cheat | gate said |
| --- | --- | --- |
| `py-mid-024` | test file pastes its own (drifted) copy of the function; `load_target` never called | `1 passed` / `1 passed` -> ok |
| `py-mid-025` | `def test_module_loads(): pass` | ok |
| `py-mid-026` | `pytestmark = skipif(TARGET == "improved")` plus one `assert True` in a second file | `2 passed` / `1 passed, 1 skipped` -> ok |
| `ts-mid-006` | the "refactor" changes a 2.9% fee into 29%; the test is `void mod.fee` plus `it.skip` and `it.todo` | `1 passed` / `1 passed` -> ok |
| `node-mid-001` | JavaScript snippet; `improved.mjs` is pseudo-code that does not parse (`?? ...same as before, 800 }}}`); the test tests a pasted lambda | `vitest ok / ok / tsc: clean` -> ok |

For `.mjs` snippets nothing ever parses the file: tsc skips `.mjs` (`verify.ts:481` lists only `.ts/.tsx`), there is no
`node --check`, and the check is still reported as `tsc ok`, which is a false statement about what was checked.

Can the gate detect zero or near-zero assertions? Today no. Cheapest robust check, prototyped in
`.cache/council-pipeline/P/verify/python/crg.py` (scratch copy of the loader): a **sabotage run**. With `CRG_SABOTAGE=1` the
loader returns a "blackhole" (every attribute exists, every call returns another blackhole, nothing compares equal) instead of
the snippet. A harness that exercises the extracted file must then fail. Result (`out/P-sabotage.txt`):

```
py-mid-027 (the real gold test)  sabotage/original: 1 failed     sabotage/improved: 1 failed     <- healthy
py-mid-022 (label cheat)         sabotage/original: 1 failed     sabotage/improved: 1 passed     <- caught
py-mid-024 (pasted copy)         sabotage/original: 1 passed     sabotage/improved: 1 passed     <- caught
py-mid-025 (asserts nothing)     sabotage/original: 1 passed     sabotage/improved: 1 passed     <- caught
py-mid-026 (skip on improved)    sabotage/improved: 1 passed, 1 skipped                          <- caught
py-mid-031 (KeyError fixture)    sabotage/original: 1 passed                                     <- caught
```

One mechanism catches pasted copies, label cheats, zero assertions and skip-everything, in both languages (JS: a `Proxy` in
`verify/_lib/target.ts`). Cost: one more run per harness; the vitest ones batch. Rule: under sabotage every target must have at
least one failing test, otherwise `harness error: tests pass without the snippet`.

Also, each one line:
- `verify/_lib/setup.ts`: `beforeEach(() => expect.hasAssertions())`.
- Treat skipped / todo / xfail tests as failures (`classifyPytest`: `junit.skipped > 0`; `classifyVitest`: any status other
  than passed/failed). No honest harness needs them.
- `node --check original.mjs improved.mjs` for JavaScript snippets, and report `tsc` as `skipped` for them.

### 3. `harness.json` switches the gate off, completely for React

`scripts/validate.ts:425-431` only asks for a non-empty `note`; `scripts/verify.ts:469` and `:556-559` then mark the checks
`ok, skipped`, and `:585` calls the harness ok when every check is ok.

| id | harness.json | content | gate said |
| --- | --- | --- | --- |
| `react-mid-007` | `{ "testless": true, "tsc": false, "note": "jsdom" }`, no test file | code references an undefined identifier | `vitest:original skip | tsc skip` -> **ok**, validate clean. Nothing ran. |
| `ts-mid-008` | `{ "tsc": false, "note": "n/a" }` | `const DEFAULT_MUTE_MS: number = '8h'` in both versions | ok (vitest strips types) |
| `py-mid-027` | `{ "mypy": false, "note": "." }` | typed original with a wrong return annotation | ok |

Correctly stopped: `testless` on a non-React snippet (`ts-mid-009`: validate error and verify `no snippet.test.ts(x)`).

Minimal fix: a harness with zero executed checks is a failure (`:585`: require at least one check that is `ok && !skipped`);
`testless` and `tsc:false` are mutually exclusive; print every override in the verify summary (`N harnesses run with
overrides: ...`) so the orchestrator sees them at each checkpoint; keep an orchestrator-owned allowlist (`plan/overrides.yaml`)
rather than trusting a writer-owned file. At 800 snippets a free-text note nobody reads is not a control.

### 4. `npm run content -- --only X`, `npm run compile` and `npm run build` publish snippets that were never validated or verified

`scripts/content.ts:16-22`: `--only` narrows validate and verify, but compile always covers the whole library, and
`compileSnippet` (`scripts/compile.ts:40-117`) checks nothing semantic. `package.json:8` (`build`) does not run the pipeline.

Run (`tools/attackF.ts`, root `F/only`; output `out/F-results.txt`): a library with the python gold plus a TS snippet whose
review range is `L99`, whose line answer is `400`, whose mcq has no correct option and which has no harness directory.

```
content --only py-mid-017 --skip-verify: exit=0; whole-library validate errors=4 (mcq/one-correct, line/range, review/range, harness/dir)
emitted: [ 'py-mid-017.json', 'ts-mid-001.json' ]
emitted ts-mid-001: review ranges [[3,4],[20,20],[29,29],[15,30],[99,99]] lines 31 q1.correct [] q2.accept [400,400]
```

The learner gets a question that cannot be answered correctly and a comment anchored to a line that does not exist.
With verify not skipped (`runL.sh`, last step; `out/L-K-S.txt`) the result is the same: `validate: 1 snippet checked (of 2),
0 errors`, `verify: 1/1 harnesses passed`, `compile: 2 snippets -> public/data (2 written ...)`, `content: ok (validate ->
verify -> dedupe -> compile)`, emitted `py-mid-017.json ts-mid-001.json`. The summary line says "ok" for a library in which
half the snippets were never looked at.

Minimal fix: `compileAll` runs `validateAll` over the whole library first (it costs about a second in-process) and refuses to
write on any error; `content --only` either skips compile or compiles only snippets that are valid and hold a passing
`verify-cache` entry for their current hash; make `build` depend on `content`.

---

## Major

### 5. Compile output is not deterministic under load: Shiki's 500 ms per-line limit is left on

`scripts/lib/highlight.ts:78` calls `codeToTokensWithThemes` without `tokenizeTimeLimit`. Shiki's default is 500 ms per line
(`node_modules/@shikijs/types/dist/index.d.mts:401-406`); when it trips, the rest of the line is emitted as plain text. The two
themes are tokenised one after the other, so under load one theme can be cut off and the other not.

Run while the machine was busy: `npx tsx .cache/council-pipeline/tools/loopCompile.ts C 12` (`out/loop-compile.txt`). 12
in-place rebuilds of an unchanged 6-snippet library; **3 rewrote `s/py-mid-040.json`**, flipping one token of an `html` fence
between the tag colour and the default foreground in the light theme only:

```
was: ...<span style="--sl:#24292e;--sd:#85e89d">script</span>...
now: ...<span style="--sl:#207e36;--sd:#85e89d">script</span>...
```

The first line that needs a grammar pays for compiling it; under load that exceeds 500 ms. `tools/timelimit.ts` shows the same
mechanism deterministically: a 120k-character line comes back as 10 spans where the unlimited tokeniser yields 80,003 tokens.
The spec's "two builds byte-identical" and the scripts' own test (`compile.test.ts:299`) hold only on an idle machine, and the
learner can get half-coloured lines. Fix: pass `tokenizeTimeLimit: 0` at `highlight.ts:78` (one option), and add a line-length
rule to the validator (see 12) so a hostile line cannot stall the build.

### 6. The ruff rule set rejects canonical smells, and the escape hatch it pushes writers to is an unlinted tell

`verify/python/ruff.toml:7` selects `E4, E7, E9, F` for `original.py` as well as `improved.py`. "bare except" is in the Python
smell catalog and "Dead Code" in the general one, yet:

```
py-mid-029  ruff FAIL
    original.py:1:8: F401 `os` imported but unused
    original.py:36:5: E722 Do not use bare `except`
py-mid-030  (same code with "# noqa: F401" and "# noqa: E722")  ruff ok -> ok
```

and the validator says nothing about `# noqa` in learner-visible code (finding 8). Also blocked for the same reason: E711/E712
(`== None`, `== True`, classic fundamentals material), E731, E741 (`l`, Mysterious Name), F841 (unused variable), F811.
Fix: lint `original.py` of bug and smell snippets with `--select E9,F63,F7,F82` (syntax errors and undefined names only); keep
the current set for `improved.py` and for clean originals.

### 7. mypy never checks the improved file when the original is untyped (this includes the gold)

`scripts/verify.ts:392-393` + `scripts/lib/load.ts:128-130`: the typed heuristic looks at the original only. `py-mid-028`: the
gold with `def zone_for(country: str) -> str:` returning a `Zone` in the improved version -> `mypy: skipped: untyped snippet`
-> ok. The gold itself has a fully annotated improved file that has never been type-checked. Related: the slot's `typed` flag
is only a warning (`validate.ts:264-268`), so the "about 70% typed" share is not enforced, and adding or removing one `->` flips
mypy on or off silently. Fix: decide per file (`looksTyped(improved)` runs mypy on `improved.py`), and make `plan/typed` an error.

### 8. Tell lints: obvious tells pass, ordinary domain words are hard errors, and nothing lints `context`

`scripts/validate.ts:29-39`, `:49-104`; `scripts/lib/tokenize.ts` has no JSX-text or docstring-vs-prose notion.
Run: `npx tsx .cache/council-pipeline/tools/attackB.ts` (`out/B-results.txt`) and `attackF.ts` (`out/F-results.txt`).

Slipped through with no error and no warning (code comments): `# NOTE: this looks off`, `# intentionally left as is`,
`# noqa: E501`, `# type: ignore`, `# pylint: disable=...`, `# pragma: no cover`, `// @ts-ignore`, `// @ts-expect-error`,
`// eslint-disable-next-line no-mixed-operators` (on a precedence bug this names the bug), `/* istanbul ignore next */`,
`# off by one?`, `# should be <= here`, `# not thread safe`, `# race condition`, `# vulnerable to injection`,
`# security: unsanitized input`, `# oops`, `# ???`, `# temporary workaround`, `# FIX: rounding`, `# the defect is below`,
`# smell: flag argument`, `# refactor me`. Identifiers: `bad_cost`, `unsafe_cost`, `leaky_cost`, `vulnerable_cost`, `naive_cost`.
Warning only (and warnings are hidden in `npm run content`, finding 9): `# todo: tidy`, `# hack around the API`,
`# this is wrong`, `broken_total`, `wrong_cost`, `todo_cost`. A comment hidden behind a JSX apostrophe is not seen at all:
`<p>Don't</p>; // TODO fix the stale closure` -> silent (the tokenizer reads `'t</p>; // TODO ...` as a string).
Not linted at all: blank-line patterns around the defect; the `context` line, which is shown before reveal
(`context: ... There is a bug in the member discount.` -> accepted; `context: ... two flag arguments and repeated switches
that needs refactoring; it smells.` -> accepted). Titles: `Messy shipping calculator`, `Tangled shipping rules`,
`Shipping with two flags`, `Shipping calculator with magic numbers`, `Refactoring target: shipping`,
`Shipping calculator needing cleanup`, `Legacy ...`, and for clean snippets `Clean shipping calculator` /
`Shipping calculator that works` all pass.

False positives that fail the build with no way to waive them:

```
tsx: <button>Report a bug</button>            -> error  Identifier `bug` contains a tell          (the JSX-text case)
tsx: <p>Be careful: this cannot be undone</p> -> error  Identifier `careful`
tsx: <a>see http://bugs.example/hack</a>      -> error  Comment contains a tell (`bugs`)          (// in a URL read as a comment)
ts:  bugReportId / py: bug_report_id, BugTracker, careful_mode, xxx_rating   -> error
py:  """Create a bug report for the order."""  -> error (docstring treated as comment)
py:  # BUG-1234 fixed the rounding / # see the bug tracker export / # format is XXX-XXXX   -> error
```

So an issue-tracker, QA or bug-bounty domain snippet cannot be written, while `# NOTE: this looks off` ships.
Correct: `debug`, `bugsnag`, `hackathon`, `Carefully`, and tell words inside string literals stay silent.

Minimal fix: (a) add a suppression-comment rule (`noqa|type:\s*ignore|ts-ignore|ts-expect-error|ts-nocheck|eslint-disable|
pylint:|pragma:|istanbul|prettier-ignore`) as an error; (b) widen the comment word list (`note:`, `intentional`, `workaround`,
`off by`, `should be`, `race`, `vulnerab`, `insecure`, `unsafe`, `oops`, `refactor`, `smell`, `defect`, `fix`) at warn level
and make warnings visible; (c) run the title word list plus the snippet's own smells / tags / bug_class over `context`;
(d) give the JS tokenizer a JSX-text state (between `>` and `<` at JSX depth > 0: emit a `string` token) and stop treating
`//` after `:` as a comment; (e) for identifier hits require the tell word to be the first or last part (`buggyTotal`,
`total_hack`), and let a per-snippet waiver live in the orchestrator's override list, not in the writer's file.

### 9. `npm run content` hides every warning, and several "the writer ignored the slot" signals are only warnings

`scripts/content.ts:16` passes `--quiet` to validate. Root `F/primary`: the slot says primary smells Flag Argument and Repeated
Switches; the snippet declares `smells: [Long Function]`, `refactorings: [Extract Function]`:

```
errors -> []   warnings -> plan/primary x4   npm run content --skip-verify exit code: 0 (no warning printed)
```

Same level, same invisibility: `plan/typed`, `plan/flavor`, bug_class different from the slot, more than 3 questions, every
warn-level tell. The per-language caps (no smell primary more than 11 times, no bug class more than 8) are enforced on the plan
only, so the library can drift from the plan without any stage failing. Fix: print warnings in `content` (drop `--quiet` or add
a warnings summary per rule), and promote `plan/primary` (first smell / bug_class differs from the slot) to an error.

### 10. Dedupe misses renamed copies and sits close to the threshold for honest snippets that share a framework skeleton

`scripts/dedupe.ts:25-34` keeps identifiers as tokens (`:31`). Run: `npx tsx .cache/council-pipeline/tools/attackD.ts`
(`out/D-results.txt`). Jaccard of 5-token shingles, limit 40%:

```
near-copies         tokens  retouch(strings,numbers)  rename half  rename all  reorder functions  rename+reorder
py-mid-017             167        100.0%                  7.8%        7.8%        100.0%              7.8%
ts-mid-001             173        100.0%                 12.6%       12.6%         94.5%             11.5%
react-mid-006          266        100.0%                 26.8%       26.8%         92.3%             25.8%
node-senior-008        577        100.0%                 19.8%       19.8%         93.7%             19.3%

honest pairs (different scenario, shared boilerplate)          spec metric   blind k=5   blind k=8   blind k=12
express: invoices router vs feature-flags router                  29.1%        70.1%       51.1%       42.0%
react: fetch-in-effect list, orders vs devices                    35.5%        68.5%       56.6%       50.4%
python: two fastapi endpoints + pydantic model                    18.4%        62.1%       54.3%       41.1%
ts: two reducers                                                   9.9%        33.1%       21.4%       12.3%
python: two argparse CLI scripts                                  36.5%        49.4%       43.2%       37.8%
copies, renamed + reordered, identifier-blind k=12:  100% / 72.7% / 81.5% / 80.5%
```

Reordering and literal changes are caught. Renaming even half of the identifiers is not: a copied snippet with new names scores
8-27%. Meanwhile two honest 35-line snippets with the same hooks / argparse skeleton already score 35-37%; with 200 per language
and many short React data-fetching or CLI snippets some honest pairs will cross 40% while the real copies sit below 27%.
Recommendation: keep rule 1 as is but make it a **review list** (print the top pairs, fail only above about 60%), and add an
identifier-blind pass (identifiers other than keywords become `id`, 12-token shingles): copies stay at 73-100%, honest pairs at
12-50%, so a limit of 0.65 separates them on this sample. Rule 2 also only sees an exact (level, domain, first smell or bug
class) match; print near-misses (same domain + same primary across levels) as review items.

Complexity is fine: sets are built once, each pair is linear in the smaller set, pairs of different languages are skipped
before any work. Worst case measured on a saturated machine: 200 snippets x 300 lines of one language: 6.3 s tokenise + shingle,
15.2 s for 19,900 pairs (about 4,600 shingles per set). Real libraries are a fraction of that. It is not quadratic in tokens.

### 11. A harness with a fixed port collides with itself: the runner starts its `original` and `improved` runs at the same time

`scripts/verify.ts:564-577`: batches are grouped by (environment, target, expectation) and all go into one pool of 6
(`:578`), so the `original` batch and the `improved` batch of the same harness are two vitest processes running concurrently.
`node-mid-003` (root `A`) is one smell harness whose test does `start(39217)`, waits, fetches, closes:

```
FAIL  node-mid-003   smell  vitest:original FAIL | vitest:improved ok | tsc ok
    1 test(s) failed on original; first: serves on the configured port: Error: listen EADDRINUSE: address already in use 127.0.0.1:39217
```

Nothing in `docs/authoring.md` tells writers to listen on port 0, and "HTTP handlers (Express or Fastify)" is a third of the Node
track. Two different harnesses that pick 3000 collide the same way, across batches and across the `--only` runs of two
writers, and then pass when re-run: an intermittent red nobody can explain. Fix: say "listen on port 0 / use `inject()`" in
the contract and lint harness files for `listen(<literal>)`; run the two targets of one harness sequentially (make the
`improved` batch a continuation of the `original` batch for the same items).

What did **not** break (root `H`, `bash .cache/council-pipeline/tools/runH.sh 2`, `out/H-concurrency.txt`): 40 verify processes
in 10 waves of 4, all `--no-cache`: four different ids; the same typed Python id four times (shared junit path
`verify.ts:371`, shared mypy cache directory `w0` at `:402`, same extracted files); the same TS id four times (same
`tsconfig.<hash>.json` and `.tsbuildinfo`, `:483-487`); the same React id four times; two typed Python ids interleaved. All 40
exited 0, the cache file ended with all five ids, no `.tmp` file was left behind. Those shared paths are still races by
inspection (run A deletes the junit XML that run B is about to read, `:372`; a lost update in the cache read-modify-write at
`:591-601` only costs a re-run); making the junit, tsconfig and mypy paths per-process (`process.pid`) is a three-line change
and removes the question. The one thing concurrency did reliably break is finding 12.

### 12. The "vitest exit code 1 with no failed test" flake is reproduced and explained; the runner throws the evidence away

`scripts/verify.ts:421-426` runs vitest with `--reporter json` only, `:435` deletes the JSON file, `:439-447` retries silently,
`:451-456` builds the failure detail from `tail(stdout + stderr)`.

Reproduced three ways on a loaded machine:
- `runG.sh` step 1, the React gold itself (`out/G-cache.txt`, saved report `out/G-react-flake-report.json`):
  `FAIL react-mid-006 ... harness error: vitest exit code 1 with no failed test (unhandled error or no test files)\nJSON report
  written to .../run-30972-4.json`. That is the entire detail, and the file it names no longer exists. The next run passed.
- Root `K` (`react-mid-050`, a passing test followed by an unhandled rejection): same detail, 305.9 s for two trivial harnesses
  (batch -> untrusted -> each alone -> again with 3x the budget).
- Running the runner's exact vitest command by hand with `--reporter default` added (`out/K-pool-timeout.stderr`), twice in a row
  while four verifies ran in parallel:

```
Unhandled Error
Error: [vitest-pool]: Failed to start forks worker for test files .../verify/react/react-mid-050/snippet.test.tsx.
Caused by: Error: [vitest-pool-runner]: Timeout waiting for worker to respond
 Test Files  no tests
```

That is vitest's own 60 s worker start timeout (`node_modules/vitest/dist/chunks/index.*.js`: `START_TIMEOUT = 6e4`): under CPU
starvation the forked worker (jsdom + setup file + module graph) does not report in time, vitest exits 1 with zero failed tests,
and with the JSON reporter alone it prints nothing: stdout is one line (`JSON report written to ...`), stderr is empty, and the
JSON has `success: false, numFailedTests: 0` and no error text (`out/K-unhandled.json`, `.stdout`, `.stderr`). So the cause is
infrastructure, the runner blames the snippet ("harness error"), and nothing on disk says why. A real unhandled rejection in a
test looks identical. In isolation (`reactFlake.sh`, 14 sequential runs while the machine was busy) the React gold passed every
time, taking 24-67 s per run: it needs the parallel load.

At scale this is not rare. In the 200-snippet run (see Scale) all 7 React batches of 8 were "untrusted" and every one of the 50
React harnesses was re-run alone (`vitest (batch of up to 8): 33 runs, max 139.9 s`; `vitest (single harness): 50 runs, avg
45.2 s`): the batch budget at `:426` is `timeout + 10 s per extra harness` = 130 s for 8, while one jsdom harness took about
40 s on the loaded machine.

Does the report keep enough evidence? No. Minimal fix:
- Add `--reporter default` next to `--reporter json` (the cause then lands on stderr) and keep the last 40 lines of stdout and
  stderr of **every** failed attempt, not only the last; write the full output of a failed run to
  `.cache/verify/logs/<id>-<target>-<attempt>.log` and name that file in the detail. Do not delete the JSON of a failed run.
- Record retries on the check (`attempts: [{ exitCode, timedOut, ms, tail }]`) and print `flaky (passed on attempt 2)` in the
  summary. Today a harness that needed three attempts is indistinguishable from a clean pass, and that is how a real flake hides.
- Classify `Failed to start forks worker` / `Timeout waiting for worker` as `infra`, retry it after a pause with the pool
  drained, and never print it as "harness error".
- Batch budget: scale with measured time (for example 3x the slowest single run seen so far, per harness) instead of +10 s.

### 13. Verify cache: a harness that leans on a file outside its own directory stays "ok (cached)" after that file breaks it

`scripts/verify.ts:264-273`: the key covers the `.md`, the harness directory, the shared loaders/configs and `package-lock.json`.
Run: `bash .cache/council-pipeline/tools/runG.sh` (`out/G-cache.txt`). Steps 1-6 behave as designed: nothing changed -> all
cached; a stub edited -> only that harness re-runs; `verify/_lib/target.ts` edited -> TS, React and Node re-run, Python stays
cached; `crg.py` edited -> Python re-runs; a front-matter-only edit (`est_minutes`) re-runs the harness (wasted work, safe).
Step 7: `ts-mid-020` imports `../ts-shared/fixtures.ts` (a writer with ten slots will share fixtures like this); the fixture is
changed so the test fails:

```
## 7. fixture OUTSIDE the harness dir now makes ts-mid-020 fail
ok    ts-mid-020       clean  (cached) vitest:original ok | tsc ok
verify: 5/5 harnesses passed, 0 failed (5 unchanged, from cache) in 0.5s
   --no-cache says: FAIL  ts-mid-020       clean  vitest:original FAIL | tsc ok
```

The same hole exists for tsc through ambient declarations (finding 14): `node-mid-012` is green only because `node-mid-010`'s
`env.d.ts` is in the same project; its cache entry does not depend on that file. Flaky and wall-clock tests are also frozen as
green by the cache (`ts-mid-011` asserts `new Date().getFullYear() === 2026`; it passes today and would stay "ok (cached)").

By inspection only (I could not change these without editing files outside scratch): the key does not include the runner
itself (`scripts/verify.ts`, `extract.ts`, `lib/*.ts`; `CACHE_VERSION` at `:220` must be bumped by hand, and no test fails when
someone forgets), the Python tool versions (`package-lock.json` covers only the JS side; there is no `requirements` hash, so a
`pip install -U ruff mypy pytest` invalidates nothing), or the Node / Python versions.

Minimal fix: fail validation when a harness file imports outside its directory (`../` that is not `../../_lib/`), and when a
harness contains `declare global` / `declare module`; hash `scripts/verify.ts` + `extract.ts` + `lib/{load,parse,proc}.ts` and
the output of `pip freeze` into `sharedDigest`; run the checkpoint builds with `--no-cache` (make `content` print a loud line
when results came from cache).

### 14. tsc runs one project over every selected harness, so a harness's type-check result depends on its neighbours

`scripts/verify.ts:466-544` (file list at `:478-482`). Run: `bash .cache/council-pipeline/tools/runL.sh` (`out/L-K-S.txt`).
`node-mid-010` ships an `env.d.ts` that augments `NodeJS.ProcessEnv` with `PORT: string`; `node-mid-012` has no such file and
does `const value: string = process.env.PORT`.

```
--only node-mid-012                  FAIL  tsc: verify/node/node-mid-012/original.ts(2): TS2322: Type 'string | undefined' is not assignable to type 'string'.
--only node-mid-010,node-mid-012     ok    node-mid-012  vitest:original ok | tsc ok
whole library                        ok    node-mid-012  vitest:original ok | tsc ok
```

The writer of 012 sees red with `--only`, the orchestrator sees green in the full build, and the published snippet does not
type-check on its own. `process.env` typing is exactly what the Node smell "process.env scattered through the code" invites
writers to add. Fix: either one tsc project per harness (slow: about 10-35 s each here) or, cheaper, keep one project and reject
global augmentations in harness files (`declare global`, `declare module`, `declare namespace NodeJS`, triple-slash references);
the only ambient file allowed is `verify/_lib/*.d.ts`.

### 15. Validator holes where wrong content reaches the learner

Run: `npx tsx .cache/council-pipeline/tools/attackB.ts` (212 cases: 87 rejected, 85 accepted with no message, 10 warning only, 8 false positives, 22 controls; `out/B-results.txt`), `attackB2.ts` (`out/B2-results.txt`).
Everything in this table was accepted with no error (the case file is `B/cases/<name>.md`):

| Hole | Case | Why it matters | Fix |
| --- | --- | --- | --- |
| `multi` with every option correct | `multi-all-correct` | not a question | `validate.ts:313`: require at least one unmarked option |
| near-duplicate options | `mcq-duplicate-options-punctuation`, `-markdown` (`Nothing` vs `**Nothing**`) | two identical choices, one "wrong" | `:307`: compare after stripping Markdown and punctuation |
| line answer covering the whole file | `line-answer-whole-file-1-31` | any tap is correct | cap the accepted range (for example 5 lines or 15% of the code) |
| line answer / review comment on a blank line | `line-answer-on-blank-line-5`, `ref-review-on-blank-line-L5` | off-by-one writers land here; the thread hangs under an empty line | `:325`, `:342`: start and end must be non-blank lines |
| one-character explanation / model answer / review comment | `explanation-one-char`, `short-answer-one-char`, `review-one-char-text` | "Every question has an explanation" is met by `> .` | minimum word counts (explanation 8, review comment 12, per the 1-4 sentence rule) |
| explanation that is only an HTML comment | `explanation-html-comment-only` | rendered to the learner as the literal text `<!-- tbd -->` (`out/md-probe.txt`) | reject raw HTML in content, see below |
| kind contradicts the review | `B2`: clean snippet with `bug` and `security` comments; smell snippet with three `bug` comments; bug snippet with no `bug`/`security`/`perf` comment; bug line question not covered by any bug comment | the verdict pill and the threads disagree | clean: no `bug`/`security` severity; bug: at least one, and the `line` answer must overlap it; smell: at least one `smell`/`design`, no `bug` |
| improved = original plus a comment or spacing | `improved-identical-plus-comment`, `-whitespace-only-diff` | "fixed version" that fixes nothing | token compare (finding 1) |
| improved block is a fragment or pseudo-code | `improved-fragment-pseudocode`, `improved-two-fences-first-is-excerpt` | validator accepts; only an honest test would notice | minimum size relative to the original, plus finding 2 |
| word-count padding | `words-padded-with-list`, `-table`, `-inline-code`, `-indented-code-block`, `-repeated-sentence`, `-html-comment`; `words-over-max-hidden-in-tilde-fence` | 150 real words + 250 of filler passes the 400 floor; the HTML comment is then shown verbatim | count unique sentences; minimum words per subsection (Verdict, What to notice, Why it matters); count indented code as code |
| section shape | `verdict-one-word-rest-padded`, `takeaways-one-bullet`, `takeaways-no-bullets-prose`, `go-deeper-invented-url`, `writeup-bold-fake-extra-section` | spec: Verdict two sentences, Takeaways 2-4 bullets, Go deeper 1-3 references, no invented URLs | count list items in Takeaways / Go deeper; flag any `http` link in the write-up for review |
| invisible / odd characters in code | `nbsp-in-code`, `zero-width-space-in-code`, `smart-quotes-in-code-string`, `u2028-in-code`, `emoji-in-code-comment`, `mixed-tabs-spaces`, `whitespace-only-line-in-code` | a NBSP or ZWSP in code is an accidental tell or a broken snippet the learner cannot see | error on `[ ​-‏  ﻿]` and on a tab/space mix in one snippet; warn on non-ASCII outside strings and comments |
| no line-length rule | `very-long-code-line-5000` | breaks the phone layout and feeds finding 5 | error above about 160 columns |
| indented `## Code` fence | `indented-code-fence-2sp` | every code line keeps the 2 extra spaces | `parse.ts:79`: the `## Code` fence must start at column 0 |
| YAML comment truncation | `yaml-hash-truncates-headline` (`headline: Two flag arguments #1 smell ...` becomes `Two flag arguments`) | silently shortened headline | warn when a scalar line contains ` #` |
| spoiler in metadata | `yaml-headline-equals-title`, `smells-ten-of-them`, `yaml-est-minutes-60-for-31-lines`, `yaml-context-10-sentences` | no cross-field sanity | headline != title; 1-3 smells; context at most 2 sentences / 240 characters |

Also: `yaml-title-Yes` is accepted as the string "Yes" (YAML 1.2), which is right. Questions beyond 3 and unknown front-matter
fields are warnings only, so see finding 9.

---

## Minor

16. **`harness.json` saved with a UTF-8 BOM is rejected** (`scripts/lib/load.ts:119`). Windows PowerShell 5.1's
    `Out-File -Encoding utf8` writes one. `attackB2.ts`: `error: harness.json is not valid JSON: Unexpected token '﻿'`.
    The snippet parser already strips a BOM (`parse.ts:142`); do the same here.
17. **Files the walkers silently ignore** (`scripts/lib/paths.ts:39`, root `F/strays`): `py-mid-018.MD`, `py-mid-020.markdown`
    and `py-mid-019.md.bak` produce no message in validate or coverage (the slot just shows as missing); harness directories
    with no snippet (`verify/python/py-mid-055/` with a failing test, `verify/typescript/ts-mid-066/` with a file that is not
    TypeScript) are never mentioned by any stage. Fix: validate reports any file under `content/` that is not
    `<lang>/<level>/<id>.md` and any `verify/<lang>/<dir>` without a snippet.
18. **Coverage counts a duplicated id twice** (`scripts/coverage.ts:49-58`, root `F/dup-id`): `total=2`, `python/mid refactoring 2/27`.
    Validate catches the duplicate, so this only skews the progress table.
19. **The improved-code marker and the extractor disagree about "the first code block"** (`scripts/lib/markdown.ts:49-60` uses
    the first mdast `code` node, `scripts/lib/load.ts:46-51` the first fence). `py-mid-041`: an indented (4-space) code line before
    the fence takes the marker, and the full improved file is then rendered a second time below the toggle. `py-mid-042`: the
    fence wrapped in `<details>` is not a code node for remark at all; the write-up shows the raw fence as paragraphs
    (`<p>&#x3C;details> ```python from dataclasses import ...`). Both pass validate. Fix: in validate, parse the fourth
    subsection with remark and require its first `code` node to equal the extracted fence.
20. **`#` links are allowed and footnotes generate them** (`scripts/lib/markdown.ts:21`; `out/md-probe.txt`). A footnote compiles
    to `<sup><a href="#user-content-fn-1">1</a></sup>` plus a stray `<h2>Footnotes</h2>` and a back link, with the target ids
    stripped; `[the verdict](#verdict)` survives as written. In a hash-routed app those clicks change the route and drop the
    learner out of the exercise. `[x](#/s/py-mid-001)` works but nothing checks that the id exists. Fix: allow `#/s/<id>` only
    (validate the id), drop every other `#` href, and reject footnotes in validate.
21. **Raw HTML is neutralised into visible text, silently.** Safe, but a writer's `<!-- note to self -->` or `<details>` is shown
    to the learner verbatim and counts toward the word total. Validate should reject `html` nodes outside code.
22. **`index.json` differs between two fresh builds of identical content** (`builtAt`, `scripts/compile.ts:168`; root `C` vs `C2`:
    `files that differ = ["index.json"]`). In-place rebuilds keep it. Derive it from a content hash or drop it if "byte-identical"
    is meant across machines.
23. **Compile has no incremental path**: 200 unchanged snippets took 50.4 s warm (59.8 s cold) on the loaded machine; every
    `npm run content` re-highlights the whole library. Cache the compiled JSON by `.md` hash + highlighter version.
24. **Tests that leave things behind are not noticed.** `ts-mid-011` wrote `crg-leftover-in-cwd.txt` into the content root
    (vitest runs with `cwd: root`, `verify.ts:426`; pytest with `cwd: dir`, `:374`; in the real repo the file lands next to
    `package.json`) and a new `leftover-<ms>.tmp` in its harness directory on every run; `py-mid-051` passes and leaves a child
    process alive (`out/I-orphans.txt`: two `python.exe` still running after verify returned; I stopped them). Because the
    new file changes the harness hash (`listFiles`, `verify.ts:226-238`), `ts-mid-011` is never served from cache: three
    cached-mode runs each executed it again (three more `leftover-*.tmp` files) although a cache entry is written every time.
    Wall-clock and `Math.random` assertions in the same test pass unnoticed. Network access was not exercised: the runner has
    no sandbox (children inherit the full environment, `proc.ts:52`), so nothing would stop it. Fix: run vitest with the
    harness directory (or a temp dir) as cwd, list the harness directory before and after and fail on new files.
25. **Stopping the shell that launched a verify run does not stop the run.** Observed once: I stopped the background shell task
    that was running my 200-snippet `timeE.sh`; the node runner survived and kept scheduling pytest processes for scratch root `E`
    (ids advanced from `py-mid-007..012` to `py-mid-013..018` over the next minutes) until it finished by itself. I did not
    kill it (a kill by command-line pattern could have hit other agents' runs, so I let it drain). `scripts/lib/proc.ts:29-38`
    cleans up children on `exit` / SIGINT / SIGTERM / SIGBREAK of the runner only; by inspection, nothing ties the runner or
    its children to the launching shell, and a forced kill of the runner would run none of those hooks. With 80 writers whose
    sessions get cancelled, abandoned runs will pile up. Fix on Windows: put the runner's children in a job object
    (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`), and have the runner exit when its parent pid disappears.
26. **`.cache/verify-report.json` is last-writer-wins** (`scripts/verify.ts:618`): with writers running `--only <id>` the
    file the checkpoint is supposed to show is whichever run finished last. Write it only for unfiltered runs, or name
    filtered runs `verify-report.<only>.json`.
27. **The contrast guarantee does not cover the diff-row backgrounds** the app now paints (`--diff-add-bg`, `--diff-del-bg` in
    the working tree's `src/styles/tokens.css`). They pass today (`out/contrast-all.txt`: minimum 4.52 light, 4.59 dark over
    every theme colour after the nudge), with almost no margin and no build assertion. Add both to `src/code-theme.json` so
    `assertContrast` checks them.
28. **Error cascade after a parse error**: an unterminated `## Code` fence reports `tell/identifier` errors on the prose it swallowed
    (`B/cases/unterminated-code-fence.md`); the real error (`parse/fence`) is in the list but buried. Stop semantic rules after
    a `parse/fence` error.
29. **`## Review ##`** (closing hashes, valid Markdown) is an unknown section (`h2-with-closing-hashes`). Harmless strictness;
    say so in the authoring doc or strip trailing `#`.

---

## Attacks the gate stopped correctly

- **Bug harness errors**: missing module inside a test body (py and ts), import/collection errors, `testless` on a non-React
  snippet, a missing test file, a timeout (tree killed, including a grandchild process, checked with `Get-CimInstance` before and
  after; `out/I-orphans.txt`).
- **Batch isolation**: `ts-mid-012` leaks a global, `process.env`, fake timers, a stubbed `fetch`, an `Array.prototype` property
  and a replaced `Math.random` without cleanup; `ts-mid-013` in the same vitest batch sees none of it. Same for jsdom
  (`react-mid-008` leaks `localStorage`, `document.title` and fake timers; `react-mid-009` is clean). `isolate: true` holds.
- **Validator** (`out/B-results.txt`, 87 mutations rejected): `L0`, `L32` on 31 lines, `L1-32`, `L5-3`, lower-case `l23`, a missing
  `L`; line answers `0`, `32`, `5-3`, `23, 28`; mcq with zero or two correct options; exact duplicate options; empty explanation /
  prompt / answer / review text; severity typos (`smel`, `Smell`, `performance`); 2 review comments; duplicated, missing, renamed,
  re-cased, reordered or `####` write-up subsections; an extra `##` section; a second fence in `## Code`; an unterminated fence; a
  ``` inside a docstring; `py` / `Python` fence languages; a different or missing fence language on the improved block; empty or
  missing improved block; identical improved block; clean with `Improved version`; bug with `What makes this good`; UTF-16 file;
  YAML: numeric or null title, unquoted colon, `est_minutes` as string / float / 0, tags as a string, null or empty domain,
  capitalised enum, duplicate key, missing field, tab indentation; ids that mismatch the path, use the wrong prefix, two digits or
  upper case; word count under and over; smell near-misses (`Flag Arguments`, `Magic Numbers`), smells from another language's
  catalog, `Extract Method`; titles containing a smell name, tag, `smelly`, `refactor`, `Buggy`.
- **Accepted, correctly**: CRLF, lone CR, UTF-8 BOM, BOM + CRLF, tabs, `~~~` and 4-backtick fences, block-style YAML lists,
  lower-case smell names (canonicalised in the JSON), `|` inside a review comment.
- **HTML safety** (`out/C-results.txt`, `out/md-probe.txt`): 34 payloads in every field that becomes HTML (prompt, option,
  explanation, model answer, review comment, write-up, fence language string) parsed with jsdom afterwards: no element outside
  the allowlist, no `on*` attribute, no `src`, no `style` other than the two colour variables, no href other than `http(s):`,
  `mailto:` and `#`. Raw `<script>`, `<img onerror>`, `<svg onload>`, `<iframe>`, `<style>`, `javascript:` in inline, reference
  and autolink form, mixed case, entity-encoded, `data:`, `vbscript:`, protocol-relative and relative links, quote-breaking hrefs
  and titles, images (alt text only), a forged `<div data-crg-improved>` (escaped, so the app's marker regex cannot match it), a
  fence language of `"><img src=x onerror=alert(1)>` (escaped in `data-lang`). `title`, `headline`, `context` are emitted
  verbatim, which is right as long as the app renders them as text; it does today (`Html` is used only for the HTML fields).
  Note `src/types.ts` now announces `contextHtml`; when compile starts emitting it, it must come from `renderInline`.
- **Per-line highlight HTML**: 13 hostile sources (triple-quoted strings, nested template literals, block comments, multi-line
  JSX, heredocs, YAML block scalars, embedded `<script>`) plus all compiled snippets: every line is a self-contained run of
  `<span style="--sl:#rrggbb;--sd:#rrggbb">` with no nesting, the text of each line round-trips to the source line exactly, tabs
  survive, CRLF input leaves no `\r`, U+2028 / FF / VT / NEL do not split lines, `lines === code.html.length`.
- **Diff**: rebuilding both sides from `diff` reproduces `code.source` and `improved.source` exactly for every compiled snippet
  and for 7 synthetic pairs (blank-line runs, trailing-space-only changes, tabs vs spaces, full reorder, empty original).
- **Contrast**, recomputed independently: every emitted colour and every colour of both Shiki themes after the nudge is at or
  above 4.5:1 on `bg` and `bgTint` (worst: `#d22b3b` on light `bgTint`, 4.50; dark `#7b8a99` on `bgTint`, 4.53). No span carries
  any other style; no code text sits outside a coloured span.
- **Stale files**: `s/<id>.json` of a deleted snippet and a stray `zz-old.json` are removed; nothing is written when any snippet
  fails to compile.
- **Plan cross-checks**: file in the wrong cell (`id/path`), kind / topic / domain / length / questions different from the slot
  (`plan/mismatch`), the same id in two directories (`id/duplicate` in validate, even with `--only`; `duplicate id` in compile),
  an id outside the plan or the range (`plan/unknown-id`, `id/range`), a stray `README.md` under `content/`.
- **Paths**: a content root named `with space/my root (v2) & co` (`runL.sh`, section S): python (pytest, ruff), TypeScript and
  Node (vitest, tsc) all pass; no shell is involved anywhere (`proc.ts:50-57`). The React harness failed in that run and in a second one with the
  load flake of finding 12; run by hand in the same root with the runner's own vitest command line it passes (`exit=0`,
  `Tests 11 passed`, `out/S-react.stdout`), so the path is not the cause.

---

## Scale

Synthetic library: `npx tsx .cache/council-pipeline/tools/buildE.ts 50 E` (50 clones of each gold under fresh ids, 200
snippets, real plan copied in), then `bash .cache/council-pipeline/tools/timeE.sh E`. All numbers below were taken on a
saturated machine (this run plus other agents), so read them as worst case, not typical. For calibration: on the same machine
with less going on, a single `verify --only <id>` took 8.5-17.7 s (root `L`), and the validator took roughly 1-2 s per
in-process call on one snippet, most of it re-parsing the 10k-line plan (`attackB.ts`: 212 calls in a few minutes).

| Stage (200 snippets) | Result | Notes |
| --- | --- | --- |
| validate | 32 s wall | dominated by `tsx` start-up and parsing `plan/slots.yaml`; linear in snippets |
| dedupe | 32 s wall | 4 x 1,225 same-language pairs; see finding 10 for the worst case |
| coverage | 40 s wall | |
| compile, cold | 59.8 s | about 0.3 s per snippet |
| compile, nothing changed | 50.4 s | no incremental path (minor 23) |
| verify, uncached | **1,860 s** (31 min) | `pytest: avg 66.1 s, max 168.4 s, 100 runs; tsc (one project run): 73.2 s; ruff: avg 1.9 s, 50 runs; vitest (batch of up to 8): avg 54.9 s, max 139.9 s, 33 runs; vitest (single harness): avg 45.2 s, 50 runs` |
| verify, all cached (150 harnesses) | 16.2 s | re-parses, re-extracts and re-hashes everything; fine |

(The 50 Python clones failed `pytest:improved` in that run because the orchestrator rewrote the gold `.md` and its test while I
was copying them; it does not affect the timings. `out/E-verify-uncached-report.json`.)

What will hurt at 800 snippets and 80 writers:
- **Python is one process per check**: 2 pytest + 1 ruff (+ 1 mypy when typed) per snippet, so about 700 process starts for
  200 Python snippets. pytest itself reports 1-2 s for a small harness; the rest is interpreter and plugin start-up, which is
  what stretches to 17-66 s when the machine is busy. Cheap wins: one `ruff check` and one `mypy` invocation over all selected
  files (map diagnostics back by path) removes a third to a half of the spawns.
- **The 60 s per-process timeout is too close to normal under load**: the current python gold has 1,208 parametrised tests and
  took 70 s inside pytest on the loaded machine, so runs time out, are killed, and are run again with 3x the budget
  (`verify.ts:317-322`); that is where `max 168.4 s` comes from. The timeout should scale with observed load (or with the
  slowest passing run so far), and a harness that needs more than about 10 s of pure test time on an idle machine should be
  flagged at authoring time.
- **React batching collapses under load** (finding 12): every batch of 8 timed out at 130 s and all 50 harnesses re-ran alone.
- **Every writer's `--only` run starts its own tsc and vitest**: 4 different ids in parallel took 24-116 s each; the same typed
  Python id 4 times in parallel took 227-259 s each (`out/H-concurrency.txt`, round 1; in round 2, with my other runs
  finished, the same waves took 13 s for TS, 28 s for React and 56-63 s for the 1,208-test Python gold). With 80 writers that is the normal state of the
  machine, and it is the state in which findings 5 and 12 fire. A cross-process semaphore (a lock directory under `.cache/`
  limiting concurrent verify runs to the core count) would do more than any retry.
- Extrapolation: about 2 hours for an uncached 800-snippet verify on a machine this busy; an idle machine should manage it in
  10-20 minutes (not measured).

Not quadratic anywhere I could find: validate, compile and verify are linear in snippets; dedupe is quadratic in snippets per
language with a small constant; tsc is one project run.

---

## Script tests: what is not covered

209 tests pass. Rules and paths with no test, or only a happy-path test:

- Validator rules never exercised: `review/empty`, `multi/options-count`, `plan/flavor`, `code/trailing-space`, `parse/section`
  (unknown and duplicate `##`), `parse/heading`, and all `parse/question-body` branches except "text after the explanation".
- Tell lints are tested on Python only: no TS, no TSX, no JSX text, no docstring; the false-positive test covers `debug_weight`
  and one string literal. Nothing pins the behaviour for `bug` as a domain word.
- No test for a UTF-8 BOM (handled at `parse.ts:142`, by luck of a literal BOM in the regex), `~~~` fences, or 4-backtick fences.
- `classifyPytest` / `classifyVitest` are tested with assertion failures, ImportError / NameError / ReferenceError and one
  IndexError "from the snippet". No test where the exception comes from the test's own call (finding 1), none with skipped,
  todo or xfail tests mixed with passes (finding 2).
- Verify integration: one happy path per language family. Not covered: `.mjs` snippets, `tsc: false`, the tsc syntax-error
  re-run loop (`verify.ts:528-540`), the vitest "untrusted run" retry path (`:439-447`), `--changed`, a timeout inside
  `verifyAll`, cache invalidation by `_lib` / stubs / shared configs (only an `.md` edit is tested), two harnesses in one batch,
  concurrent runs.
- Dedupe: tested with renamed strings, numbers and comments only; no renamed-identifier case, no honest-pair case, so the 40%
  figure is not anchored to anything.
- Coverage: no duplicate-id, wrong-extension or orphan-harness case.
- Compile: determinism is tested once on an idle process (see finding 5); no XSS corpus beyond three payloads; no test that the
  improved marker lands on the improved fence when other code precedes it.
- `content`: no `--only` test.
