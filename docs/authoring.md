# Authoring and verification contract

This file is the source of truth for how a snippet is written and how its harness is run.
Writers, reviewers and the build scripts all follow it. Everything stated here is enforced by
`npm run validate` (static rules) or `npm run verify` (the harness run) unless marked "by review".

## Files per snippet

| Path | Purpose |
| --- | --- |
| `content/<lang>/<level>/<id>.md` | The snippet (front matter, Code, Questions, Review, Write-up) |
| `verify/<lang>/<id>/` | The harness: test file, optional stubs |
| `verify/<lang>/<id>/NOTES.md` | Optional. Explains any deviation from the slot brief |

`<lang>` is `python`, `typescript`, `react` or `node`. ID prefixes are `py`, `ts`, `react`, `node`.
IDs run `001` to `075` for junior and mid, `001` to `050` for senior.

Nothing else may sit under `content/` or `verify/<lang>/`: a file with another name or extension
(`.MD`, `.md.bak`) or a harness directory without a snippet fails validation.

## Commands

| Command | What it does |
| --- | --- |
| `npm run lines -- <id>` | Prints the `## Code` block with line numbers. Use it before writing review comments and line answers. `--improved` prints the improved block. |
| `npm run validate -- --only <id>` | Static checks of one snippet and its harness files. |
| `npm run verify -- --only <id>` | Runs the harness contract for one snippet (`--no-cache` forces a re-run). |
| `npm run content` | validate, verify, dedupe, compile for the whole library. Warnings are printed. |

Both `validate` and `verify` must pass before a slot is reported done. In the verify summary,
`vitest:original ok (failed as required)` / `pytest:original ok` on a **bug** means the tests failed on
the original, as the contract demands.

## Markdown format

Front matter fields (all required):

```yaml
id: py-mid-017
title: Shipping cost calculator      # neutral; shown before reveal; must not name or hint at the issue
headline: Two flag arguments hide six pricing rules   # revealing; shown after reveal; must differ from the title
lang: python                         # python | typescript | react | node
level: mid                           # junior | mid | senior
kind: smell                          # bug | smell | clean
topic: refactoring                   # refactoring | logic | errors | api-naming | security | performance | testing | fundamentals
tags: [flag-argument, repeated-switches]   # kebab-case, 1 to 6
smells: [Flag Argument]              # canonical names; non-empty for kind smell, [] otherwise; the slot's primary smell comes first
refactorings: [Remove Flag Argument] # canonical names; non-empty for kind smell
bug_class: null                      # the slot's bug class (kebab-case) for kind bug, null otherwise
domain: shipping                     # the slot's domain
context: One or two sentences on where this code lives.   # shown BEFORE reveal: it must not hint (at most 320 characters)
est_minutes: 6
```

Optional fields (amendment A10; the validator checks each):

```yaml
notice_first: L22-29                 # where the expert starts reading; marked "Start here" after reveal (at most 8 lines)
false_alarm: The tempting wrong ...  # clean only: the blocking comment a reviewer is tempted to leave, and why it is wrong (12+ words)
clean_style: trap                    # clean only: trap | showcase | nits (as the slot says)
resembles: [async-ordering]          # clean only: the smell or bug class it looks like; feeds spaced re-tests
variant_of: py-mid-017               # a deliberate sibling of another snippet (as the slot says)
path: async                          # skill path overlay (as the slot says)
format: diff                         # file (default) | diff | multi-file (as the slot says)
pr_description: Adds retry ...       # diff only: the intent of the change, as its author wrote it
questions_in_order: true             # a later question opens only once the one before it is answered
```

YAML treats ` #` as the start of a comment. Quote any value that contains one
(`headline: "Rule #1 is written twice"`), or the value is cut short and validation fails.

Body sections, in this order:

1. `## Code`: exactly one fenced block, starting at column 0. Fence language: `python`, `typescript`,
   `tsx`, or `javascript` (`javascript` only for Node ESM snippets). React snippets use `tsx`.
   - `format: multi-file`: one fence per file, each with `file=<relative path>` after the language
     (```` ```typescript file=src/orders.ts ````). Line numbers run on across the files in order, so
     `L` references and line answers address the joined listing. Extraction writes each file to
     `original/<path>` in the harness folder, and `original.<ext>` is a generated re-export stub for the
     first (entry) file (`export * from './original/<entry>'`; Python `from original.<mod> import *`).
     So the entry file must use named exports (a default export is not re-exported), and Python files
     of a multi-file snippet import each other relatively (`from .pricing import x`), since they run
     as a package under `original/` or `improved/`.
   - `format: diff`: two fences, the version before the change marked `base`
     (```` ```typescript base ````) and then the version under review. Line numbers refer to the new
     version. Extraction also writes `base.<ext>`.
2. `## Questions` (optional, per the slot): **1 to 3** questions, `### Q<n> <type>` headers numbered
   from 1, type `mcq | multi | line | short`.
   - `mcq`: 3 to 5 options as `- [ ]` / `- [x]`, exactly one `[x]`.
   - Under each option, an indented `why:` line says why a reader picks it (all options or none).
     It is shown after reveal as "Why each option is tempting"; write one for every new question.
   - Options share one shape: all values, or all outcomes with no reason clause. The key must not be
     the only short option, the only long one, or the only one without a "because" (warned).
   - `multi`: at least one `[x]` and at least one `[ ]`.
   - Options that differ only in Markdown or trailing punctuation (`Nothing` / `**Nothing**.`) count as the same option.
   - `line`: `answer: 28` or `answer: 28-31`, or up to 3 places separated by commas (`answer: 23, 28`).
     Together they accept **at most 5 lines**, each starting and ending on non-blank lines. The learner
     must touch every place and pick nothing outside them.
   - `short`: `answer: <model answer>` (at least 3 words), then 2 to 4 `point: <key point>` lines: the
     ideas a complete answer covers. After reveal the learner ticks the points they had.
   - No prompt or option names a line that answers another question (error).
   - Every question ends with a `> explanation` blockquote of at least 8 words.
   - A bug snippet with questions includes one `line` question that locates the bug.
   - Clean traps no longer need an "Is there a bug here?" question: every exercise now asks the
     learner for a call (bug, smell or looks fine) before reveal, so spend the question on tracing.
3. `## Review`: 3 to 8 lines of `- L<start>[-<end>] | <severity> | <comment>`.
   Severity: `bug | security | perf | smell | design | nit | question | praise`.
   - Each comment is at least 12 words: what, why, what instead.
   - A range starts and ends on non-blank lines of the code.
   - clean: at least one `praise`, and no `bug` or `security` comment.
   - At most 2 comments end on the same line: a stack of cards under one block is a wall on a phone.
   - bug: at least one `bug`, `security` or `perf` comment on the defect.
4. `## Write-up`: `###` subsections in this fixed order (there is no `Verdict`; the headline and the
   verdict card say it):
   `What to notice`, `Why it matters`, then one of
   `Improved version` (smell) / `Fixed version` (bug) / `What makes this good` (clean),
   then `Takeaways`, `Go deeper`.
   - For smell and bug, the **first code block** of that fourth subsection is the complete improved/fixed
     file, in the same fence language as `## Code`, starting at column 0, with no indented code before it
     and no wrapper around it. The app replaces it with the Improved / Diff / Original toggle.
     Further code blocks after the first are allowed and are rendered in place.
   - The improved/fixed file must differ from the original in more than comments and whitespace.
   - `Takeaways` is a list of 2 to 5 bullets. `Go deeper` lists 1 to 3 named references (no invented URLs).
   - The first bullet is the key idea: one sentence, at most 30 words, that makes sense without the code.
     The app shows it on its own after reveal (as "One thing to remember", in the workout recap and in
     the glossary). The build publishes it as `keyIdea`; over 30 words is a warning (`writeup/key-idea`).
     Do not open it with a pronoun that needs the code ("This", "It") (A11).
   - Word count, ceilings only (A10): junior at most 450, mid 700, senior 1,000. Aim for the middle
     and say each point once: the review holds the finding and the fix, the write-up the cost and the
     principle, the takeaways the generalisation. Caveats that exist to satisfy a reviewer (edge cases of
     behaviour preservation, encoding trivia) go in the harness `NOTES.md`, not in learner prose.
     The count covers the prose of every
     subsection, **including Takeaways and Go deeper**, and nothing else: fenced or indented code and
     tables do not count, an inline code span counts for at most 3 words, and a sentence repeated
     verbatim counts once.

Markdown rules for every field that is rendered (questions, review comments, write-up):
no raw HTML (not even `<!-- comments -->`: it would be shown as literal text), no footnotes, and the
only in-app link form is `#/s/<id>` to an existing snippet. Put anything with angle brackets in backticks.
A heading may carry closing hashes (`## Review ##`).

Line count is the number of lines in the `## Code` block. Buckets: short 10 to 40, medium 41 to 120,
long 121 to 300.

### Code rules (original and improved/fixed)

- **Formatter-stable.** TypeScript, TSX and JavaScript blocks must already be what
  `prettier --single-quote --print-width 100` (prettier 3) produces; Python blocks what
  `ruff format --line-length 100` produces. Validation fails otherwise and names the first difference.
  Format a scratch copy of the block and paste the result:
  `npx prettier --single-quote --print-width 100 --stdin-filepath x.tsx < scratch.tsx`, or
  `.venv/Scripts/python -m ruff format --line-length 100 scratch.py`. (Do not point the prettier CLI
  at `verify/**/original.*`: those files are git-ignored, and prettier silently skips ignored files.)
- No line longer than 100 characters, including comments and strings.
- No invisible characters (non-breaking space, zero-width space, U+2028, BOM), no whitespace-only lines.
- No suppression comments: `# noqa`, `# type: ignore`, `# pylint:`, `# pragma:`, `// @ts-ignore`,
  `// @ts-expect-error`, `// eslint-disable...`, `/* istanbul ignore */`, `// prettier-ignore`.
- No `declare global`, `declare module`, `declare namespace` or `/// <reference`.
- Relative imports stay inside the harness directory: `./db`, never `../shared`.

### Teaching quality (A10)

- A doc comment must not state the invariant the bug breaks ("meaningless while `muted` is false"):
  learners learn to hunt for such comments instead of reading the code.
- The code is a realistic module, not a puzzle: a strong reviewer should need more than ten seconds.
- A clean snippet that is not a trap is ordinary good code with nothing suspicious in it. Traps look
  wrong and are fine; showcases are just good; `nits` snippets are worth approving with one or two
  small comments, the most common real review outcome.

### Tells

The code view, the title and the context are shown before reveal. They must not give the kind or the
issue away.

- Comments (and Python docstrings): `TODO`, `FIXME`, `HACK`, `XXX`, `bug`, `buggy`, `careful` fail.
  Softer words (`note:`, `workaround`, `should be`, `off by`, `race`, `unsafe`, `refactor`, `fix`,
  `wrong`, `broken`, `???`, ...) are reported as warnings: read each one and decide.
- Identifiers: `buggy`, `hack`, `fixme` in any position and `bug` as the whole name or its last word
  (`knownBug`) fail. Domain uses (`bugReportId`, `BugTracker`, `# BUG-1234`, "bug report") only warn.
- String literals and JSX text are user-facing text and are not linted.
- Title and context: no smell name, multi-word tag or bug class of the snippet, and none of the
  giveaway words (`bug`, `broken`, `wrong`, `smell`, `messy`, `tangled`, `refactor`, `unsafe`,
  `vulnerable`, and for titles also `clean`, `works`, `cleanup`, `magic`, `fixed`, `improved`).
- A tell that is a genuine domain word can be waived by the orchestrator in `plan/lint-waivers.yaml`.
  Writers do not edit that file; ask through NOTES.md.

## Harness contract

The build extracts two files into the harness directory before running anything:

| Generated file | From |
| --- | --- |
| `original.<ext>` | the `## Code` block (multi-file: a re-export stub for the entry file; the files are under `original/`) |
| `improved.<ext>` | the first code block under `Improved version` / `Fixed version` (absent for clean; multi-file: a stub, files under `improved/`) |

`<ext>` is `py`, `ts`, `tsx`, or `mjs` (for `javascript` fences). These files are generated and git-ignored:
never write them by hand, and never copy snippet code into a test. The test must exercise the extracted files,
so the published code and the tested code cannot drift.

Because the files sit in the harness root, a snippet's relative imports resolve against the harness directory.
If the snippet has `from app.db import get_connection` or `import { db } from './db'`, put a small stub at
`verify/<lang>/<id>/app/db.py` or `verify/<lang>/<id>/db.ts`.

The runner executes the tests once per target and sets `CRG_TARGET` to `original` or `improved`.
The two runs of one harness never overlap.

| Kind | `CRG_TARGET=original` | `CRG_TARGET=improved` |
| --- | --- | --- |
| bug | at least one test **fails**, at least one test **passes** | all pass |
| smell | all pass | all pass |
| clean | all pass | not run |

Rules that apply to every harness:

- **A bug is reproduced by a failing assertion**, or by an exception that the original itself raises
  (the innermost frame inside the harness directory is `original.<ext>`). An exception raised by the test
  file or by a stub (`AttributeError`, `TypeError: x is not a function`, a missing fixture key, a timeout)
  is a harness error. State the correct behavior as an assertion; it then fails on the original and
  passes on the fix.
- **A bug harness never reads `TARGET` / `CRG_TARGET`.** The same assertions run against both files. If the
  fix must change an API, test through the part that did not change.
  A smell harness may read `TARGET`, only to adapt to a different API in the improved version.
- **Sabotage run.** The runner runs every harness once more with `CRG_SABOTAGE=1`, where `load_target` /
  `loadTarget` return a "blackhole" object instead of the snippet (every attribute exists, every call
  returns another blackhole, nothing compares equal). The harness **must fail** in that run. A harness
  that still passes never depended on the published code: a pasted copy, a test that asserts nothing, an
  assertion on a label. Never read `CRG_SABOTAGE` in a test.
- **Minimum strength.** bug: at least 2 tests, at least one of which passes on the original (it pins
  behavior the bug does not touch). smell and clean: at least 3 assertions.
- **No skips.** `skip`, `skipif`, `xfail`, `it.skip`, `it.todo`, `it.only` and tests reported as skipped
  count as failures. In vitest every test must make at least one `expect` (`expect.hasAssertions()` is
  set for you).
- **Characterization tests** (smell) take their expected values from the original implementation, not
  from numbers typed into the test: `original = load_target(name="original")` /
  `await loadTarget(import.meta.url, 'original')`, then assert that the target returns what the original
  returns over a grid of inputs. Pin a few literal cases as well.
- **Self-contained.** Harness files import nothing from outside the harness directory except
  `../../_lib/*` (TypeScript) and `crg` (Python). No `sys.path` edits, no `../shared-fixtures`.
  Copy shared fixtures into each harness.
- **No global declarations** in harness files (`declare global`, `declare module`, `/// <reference`):
  all TypeScript harnesses are type-checked as one project.
- **Port 0.** A test that starts a server listens on port 0 and reads the port back
  (`server.address()`), or uses the framework's `inject()`. Fixed ports (`listen(3000)`,
  `http://127.0.0.1:3000`) fail validation: harnesses run in parallel.
- **Leave nothing behind.** No files written into the harness directory, no processes left running.
  Use a temp directory and clean it up.
- **Deterministic.** No dependence on the wall clock, random numbers or the network; freeze time
  (`freezegun`, `vi.useFakeTimers`) and stub I/O. (By review; the result cache will otherwise freeze a
  lucky pass.)

### Python

- Test file: `verify/python/<id>/test_snippet.py`, run with pytest from the harness directory.
- Load the target with the shared helper:

  ```python
  from crg import load_target, TARGET   # provided by verify/python/conftest.py + verify/python/crg.py

  mod = load_target()                       # original.py or improved.py, per CRG_TARGET
  original = load_target(name="original")   # always the original (characterization tests)
  ```

- `asyncio_mode = auto`: async tests need no marker. `xfail_strict` is on.
- `ruff check` (rules `E4, E7, E9, F`) runs on `improved.py` and on the original of a **clean** snippet.
  The original of a bug or smell snippet is only checked for syntax errors and undefined names
  (`E9, F63, F7, F82`), so a bare `except` or an unused import can be the smell.
- `mypy` is decided per file: it runs on each of `original.py` / `improved.py` that has a `->` return
  annotation. The slot's `typed` flag must match the original.
- Available packages: pytest, pytest-asyncio, freezegun, fastapi, flask, django, pydantic, sqlalchemy, httpx,
  requests. Prefer the stdlib. Do not install anything else; ask the orchestrator through NOTES.md.

### TypeScript, Node, React

- Test file: `verify/<lang>/<id>/snippet.test.ts` (or `.test.tsx`), run with vitest.
- Load the target with the shared helper:

  ```ts
  import { loadTarget, TARGET } from '../../_lib/target';
  const mod = await loadTarget<typeof import('./original')>(import.meta.url);
  const original = await loadTarget<typeof import('./original')>(import.meta.url, 'original');
  ```

- `tsc --noEmit --strict` runs over `original`, `improved`, your stubs and your test file, as one project
  with every other harness. `.mjs` snippets are not seen by tsc; they are parsed with `node --check`.
- React tests use `@testing-library/react` in jsdom. `verify/_lib/setup.ts` registers the jest-dom
  matchers and unmounts after each test; do not import jest-dom yourself.
- Available packages: react 18, react-dom, @testing-library/react, @testing-library/user-event,
  @tanstack/react-query, express 5, fastify 5, zod 4, vitest, and Node 22 built-ins (including `node:sqlite`,
  `node:test` is not used). Do not install anything else.

### Pattern: unhandled promise rejections

A rejection that nobody handles fails the whole vitest run and cannot be attributed to a test.
Use `captureUnhandled` to turn it into data:

```ts
import { captureUnhandled } from '../../_lib/unhandled';

it('reports a failed write instead of dropping it', async () => {
  const { result, rejections } = await captureUnhandled(() => mod.saveAll(failingStore, ['a', 'b']));
  expect(rejections).toEqual([]);                    // nothing escaped
  expect(result).toEqual({ saved: 1, failed: 1 });   // and the outcome is observable
});
```

Always assert on the outcome too: in the sabotage run nothing rejects, so `rejections` alone proves
nothing. In Python, assert on the awaited result or use
`loop.set_exception_handler` to collect "Task exception was never retrieved" reports.

### Pattern: the snippet is a test file (testing-topic slots)

When the code under review is itself a test suite (asserts nothing, over-mocks, tests implementation
details), the harness is a **meta-test**: it runs the snippet's tests against a correct implementation of
the module under test and against a deliberately broken one.

```ts
// verify/<lang>/<id>/snippet.test.ts
import { runSnippetSuite } from '../../_lib/meta';
import * as correct from './cart';          // the stub the snippet imports as './cart'
import * as broken from './cart.broken';    // same API, one seeded defect

it('the suite passes against the correct implementation', async () => {
  const run = await runSnippetSuite(import.meta.url, { mocks: { './cart': correct } });
  expect(run.failed).toEqual([]);
  expect(run.passed).toHaveLength(2);
});
it('the suite notices the seeded defect', async () => {
  const run = await runSnippetSuite(import.meta.url, { mocks: { './cart': broken } });
  expect(run.failed.map((f) => f.name)).toEqual(['cartTotal > multiplies price by quantity']);
});
```

The snippet imports `describe / it / expect / vi` from `'vitest'` as any real test file does. For a bug
slot ("tests that assert nothing") the second test fails on the original and passes on the fixed suite.
In Python no helper is needed: `original.py` is not collected by pytest (only `test_*.py` is), so load it
with `load_target()`, replace the function under test in its namespace with the broken implementation
(`monkeypatch.setattr(mod, "cart_total", broken_cart_total)`) and call its test functions, expecting
`AssertionError`.

### harness.json (orchestrator-granted only)

```json
{ "mypy": false, "note": "why the check cannot run, in a sentence" }
```

Keys: `mypy` (python), `tsc` (typescript, node, react), `testless` (react only: no test file, tsc only).
An override is honoured only when the orchestrator has granted the same key and value for the id in
`plan/harness-overrides.yaml`; otherwise validate and verify fail. `testless` and `tsc: false` cannot be
combined, and a harness in which no check ran fails. Every override in force is printed in the verify
summary. Writers do not edit the allowlist: explain the need in NOTES.md.

### Security snippets

Demonstrate the flaw with a minimal, harmless input (for example `' OR '1'='1` against an in-memory SQLite).
Never ship working exploit tooling.

## Runner details (as implemented in scripts/verify.ts)

- Results are cached per harness by content hash (the snippet, every file in the harness directory, the
  shared loaders and configs, the runner's own sources and the tool versions). The summary says
  `FROM CACHE` when it used the cache; checkpoint builds run with `--no-cache`.
- The output of every process is kept under `.cache/verify/logs/` and named in each failure. A check that
  passed only on a retry is printed as `flaky`. A vitest worker that could not start on an overloaded
  machine is reported as an infrastructure failure, retried alone, and never blamed on the harness.
- `npm run verify -- --jobs <n>` sets the number of parallel jobs (default 6), `--timeout <s>` the
  per-process budget (default 180).
- `npm run compile` (and so `npm run build`) writes nothing unless the whole library validates and every
  snippet holds a passing verify result for its current content. `content --only <id>` narrows the verify
  stage only.
- A filtered run writes `.cache/verify-report.<filter>.json`; only an unfiltered run writes
  `.cache/verify-report.json`.
- Extra metadata is taken from `plan/slots.yaml`: your snippet's kind, topic, domain, length bucket,
  presence of questions, primary smell or bug class and (python) `typed` must match its slot.
