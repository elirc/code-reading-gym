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
- IDs: `NNN` runs 001–075 for junior and mid, 001–050 for senior. Slots 001–025 from the first plan keep their content.
- React: one legacy class-component refactor per 25 slots in a cell. Python typed share, Node ts/js split and
  senior open-ended share keep their proportions.
- Smell-kind total: at least 35% of the library (280 or more).

Waves scale accordingly: the pilot is still 3 slots per cell; the main wave covers the rest in batches of about 10 slots per writer.

## A2. Gold example write-up length

The spec's worked example write-up ran about 300 words, below the spec's own 400-word floor for mid.
The copy in `content/python/mid/py-mid-017.md` adds two paragraphs to meet it.
