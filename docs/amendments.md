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
- Question prompts are kind-neutral: each must read naturally on a clean snippet, must not presuppose a flaw, and no
  prompt or option may answer another question. Scenario questions state their starting state.
- "Behavior preserved" includes errors raised for bad input and not mutating the caller's data; a smell harness pins both.
- Code is never compressed (blank lines removed, lines joined) to fit a length bucket.
