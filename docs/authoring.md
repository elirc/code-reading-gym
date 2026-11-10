# Authoring and verification contract

This file is the source of truth for how a snippet is written and how its harness is run.
Writers, reviewers and the build scripts all follow it.

## Files per snippet

| Path | Purpose |
| --- | --- |
| `content/<lang>/<level>/<id>.md` | The snippet (front matter, Code, Questions, Review, Write-up) |
| `verify/<lang>/<id>/` | The harness: test file, optional stubs, optional `harness.json` |
| `verify/<lang>/<id>/NOTES.md` | Optional. Explains any deviation from the slot brief |

`<lang>` is `python`, `typescript`, `react` or `node`. ID prefixes are `py`, `ts`, `react`, `node`.

## Markdown format

Front matter fields (all required unless noted):

```yaml
id: py-mid-017
title: Shipping cost calculator      # neutral; shown before reveal; must not name the issue
headline: Two flag arguments hide six pricing rules   # revealing; shown after reveal
lang: python                         # python | typescript | react | node
level: mid                           # junior | mid | senior
kind: smell                          # bug | smell | clean
topic: refactoring                   # refactoring | logic | errors | api-naming | security | performance | testing | fundamentals
tags: [flag-argument, repeated-switches]   # kebab-case, 1 to 6
smells: [Flag Argument]              # canonical names; required non-empty for kind smell, [] otherwise
refactorings: [Remove Flag Argument] # canonical names; required non-empty for kind smell
bug_class: null                      # kebab-case string for kind bug, null otherwise
domain: shipping                     # from the domain pool, kebab-case
context: One or two sentences on where this code lives.
est_minutes: 6
```

Body sections, in this order:

1. `## Code`: exactly one fenced block. Fence language: `python`, `typescript`, `tsx`, or `javascript`
   (`javascript` only for Node ESM snippets). React snippets use `tsx`.
2. `## Questions` (optional): `### Q<n> <type>` headers, numbered from 1, type `mcq | multi | line | short`.
   - `mcq`, `multi`: options as `- [ ]` / `- [x]`. `mcq` has 3 to 5 options and exactly one `[x]`.
   - `line`: `answer: 28` or `answer: 28-31`.
   - `short`: `answer: <model answer>`.
   - Every question ends with a `> explanation` blockquote.
3. `## Review`: 3 to 8 lines of `- L<start>[-<end>] | <severity> | <comment>`.
   Severity: `bug | security | perf | smell | design | nit | question | praise`.
4. `## Write-up`: `###` subsections in this fixed order:
   `Verdict`, `What to notice`, `Why it matters`, then one of
   `Improved version` (smell) / `Fixed version` (bug) / `What makes this good` (clean),
   then `Takeaways`, `Go deeper`.
   - For smell and bug, the first fenced block in that fourth subsection is the complete improved/fixed file.
     It uses the same fence language as `## Code`.
   - Word count excluding code blocks: junior 250 to 450, mid 400 to 700, senior 600 to 1,000.

Line count is the number of lines in the `## Code` block. Buckets: short 10 to 40, medium 41 to 120, long 121 to 300.

## Harness contract

The build extracts two files into the harness directory before running anything:

| Generated file | From |
| --- | --- |
| `original.<ext>` | the `## Code` block |
| `improved.<ext>` | the first fenced block under `Improved version` / `Fixed version` (absent for clean) |

`<ext>` is `py`, `ts`, `tsx`, or `mjs` (for `javascript` fences). These files are generated and git-ignored:
never write them by hand, and never copy snippet code into a test. The test must exercise the extracted files,
so the published code and the tested code cannot drift.

Because the files sit in the harness root, a snippet's relative imports resolve against the harness directory.
If the snippet has `from app.db import get_connection` or `import { db } from './db'`, put a small stub at
`verify/<lang>/<id>/app/db.py` or `verify/<lang>/<id>/db.ts`.

The runner executes the tests once per target and sets `CRG_TARGET` to `original` or `improved`.

| Kind | `CRG_TARGET=original` | `CRG_TARGET=improved` |
| --- | --- | --- |
| bug | at least one test **fails by assertion** (a collection or import error does not count) | all pass |
| smell | all pass | all pass |
| clean | all pass | not run |

### Python

- Test file: `verify/python/<id>/test_snippet.py`, run with pytest from the harness directory.
- Load the target with the shared helper:

  ```python
  from crg import load_target, TARGET   # provided by verify/python/conftest.py + verify/python/crg.py

  mod = load_target()        # the module for original.py or improved.py
  ```

  When the improved version has a different API, adapt inside the test (`if TARGET == "original": ... else: ...`).
- `ruff check` runs on `original.py` and `improved.py`. `mypy` runs on both when the snippet is typed
  (heuristic: the original contains a `->` return annotation). Both must be clean.
- Available packages: pytest, pytest-asyncio, freezegun, fastapi, flask, django, pydantic, sqlalchemy, httpx,
  requests. Prefer the stdlib. Do not install anything else; ask the orchestrator through NOTES.md.

### TypeScript, Node, React

- Test file: `verify/<lang>/<id>/snippet.test.ts` (or `.test.tsx`), run with vitest.
- Load the target with the shared helper:

  ```ts
  import { loadTarget, TARGET } from '../../_lib/target';
  const mod = await loadTarget<typeof import('./original')>(import.meta.url);
  ```

- `tsc --noEmit --strict` runs over `original` and `improved` (not for `.mjs`). Must be clean.
- React tests use `@testing-library/react` in jsdom. If the behavior cannot be observed in jsdom, ship no test
  and set `"testless": true` with a `"note"` in `harness.json`; tsc still runs.
- Available packages: react 18, react-dom, @testing-library/react, @testing-library/user-event,
  @tanstack/react-query, express 5, fastify 5, zod 4, vitest, and Node 22 built-ins (including `node:sqlite`,
  `node:test` is not used). Do not install anything else.

### harness.json (optional)

```json
{ "mypy": false, "tsc": true, "testless": false, "note": "why any default was overridden" }
```

Any override needs a `note`.

### Security snippets

Demonstrate the flaw with a minimal, harmless input (for example `' OR '1'='1` against an in-memory SQLite).
Never ship working exploit tooling.

## Runner details (as implemented in scripts/verify.ts)

- Run one harness with `npm run verify -- --only <id>` (add `--no-cache` to force a re-run). Validate one snippet with
  `npm run validate -- --only <id>`. Both must pass before a slot is reported done.
- Python: `verify/python/pytest.ini` sets `asyncio_mode = auto`, so async tests need no marker. Shared `ruff.toml`
  and `mypy.ini` live in `verify/python/`.
- React: `verify/_lib/setup.ts` registers jest-dom matchers and runs Testing Library `cleanup` after each test.
  Tests run in jsdom. Do not import jest-dom yourself.
- A bug counts as reproduced on `original` when at least one test fails and nothing errors at suite, collection or
  setup level. A runtime exception raised by the snippet itself counts. Failures by import error, name/reference
  error or syntax error are harness failures. Prefer a plain assertion that states the correct behavior.
- `tsc --strict` also checks your stubs and test files.
- The validator lints the `## Code` block for tells: TODO/FIXME/XXX/HACK, and the words bug, buggy, careful in
  comments or identifiers, fail the build. The title must not contain the snippet's smell names, tags or bug class.
- Extra front-matter-free metadata is taken from `plan/slots.yaml`: your snippet's kind, topic, domain, length bucket
  and presence of questions must match its slot.
