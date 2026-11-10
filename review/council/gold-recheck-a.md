# Gold recheck A: py-mid-017 and react-mid-006

Reviewer: fresh adversarial pass at commit `1003080` (both content files match HEAD). Python 3.13.3, React 18, vitest 5.1.
Scratch: `.cache/council-gold2a/` (`probe.py`, `mut_py.py`, `mut_react.mjs`, scratch root `root/`).

Gates: `npm run validate -- --only <id>` gives 0 errors and 0 warnings for both. `npm run verify -- --only <id> --no-cache` is ok
for both (py: pytest original, pytest improved, sabotage, ruff; react: vitest original, sabotage, tsc).

Severity: blocker = wrong content reaches the learner; major = a defensible expert would disagree with a claim or an answer key,
or the harness misses a class of change that matters; minor = wording or hygiene, listed only where 800 copies make it matter.

No blockers. Every finding of `gold-a.md` (py) and `gold-b.md` (react) is addressed in the current text.

---

## py-mid-017

### Findings

**P1. major | Write-up "Improved version", first paragraph, and the last Takeaway | exceptions are not preserved, and the harness pins none.**

The claim is scoped ("for every order the original can price") and holds for values and types. A differential run of 4,200,000
cases found 0 differences: 8 country spellings including lowercase and `None`; negative, zero, bool and float quantities and
weights; bool, Decimal, NaN and inf subtotals; 7 truthy and falsy member values; both speeds.
Command: `.venv/Scripts/python.exe .cache/council-gold2a/probe.py`, output `fuzz 4200000 diffs 0`.

The improved version evaluates lazily where the original evaluates everything, so malformed orders behave differently, and the
last takeaway says "a refactor preserves everything a caller can observe". Same probe, original result then improved result:

```
DIFF missing subtotal non-US      ('exc','KeyError',"'subtotal'")              ('ok', 15.0, 'float')
DIFF missing subtotal US express  ('exc','KeyError',"'subtotal'")              ('ok', 12.0, 'float')
DIFF subtotal None DE             ('exc','TypeError',"'>' not supported ...")  ('ok', 19.0, 'float')
DIFF Decimal weight US member std ('exc','TypeError',"Decimal * float")        ('ok', 0, 'int')
DIFF huge int weight member       ('exc','OverflowError', ...)                 ('ok', 0, 'int')
DIFF country list                 ('ok', 19.0, 'float')                        ('exc','TypeError',"unhashable type: 'list'")
```

The first three matter: an order with a missing or `None` subtotal used to fail on every path and is now priced on every path
except domestic standard. The last row is the one input class where the scoped claim is literally false (the original prices an
unhashable country as international, the dict lookup raises). It is pathological, but the sentence says "every".
The mutant `item.get("qty", 1)` in the improved version survives the harness (1208 passed).

Suggested fix, which keeps the claim simple: evaluate the subtotal test where the original does.

```python
    zone = ZONE_BY_COUNTRY.get(order["country"], Zone.INTERNATIONAL)
    over_threshold = order["subtotal"] > FREE_SHIPPING_SUBTOTAL

    domestic_standard = zone is Zone.DOMESTIC and speed is Speed.STANDARD
    if domestic_standard and (over_threshold or is_member):
        return 0
```

Add to the prose: "Malformed orders fail as before (a missing key raises `KeyError`), with one exception: a free order is
returned before its rate is computed, so a weight that cannot be multiplied by a rate no longer raises on the free path."
Add two harness tests with `pytest.raises(KeyError)`: an order without `subtotal` on a non-US order, and an item without `qty`,
asserted on the target and on the original.

**P2. major | harness `test_snippet.py`, `ITEM_SETS` and the axes | the grid stops at 12 kg, quantities 1 to 3 and bool flags.**

Command: `.venv/Scripts/python.exe .cache/council-gold2a/mut_py.py` (pytest against a mutated `improved.py` or `original.py` in the
scratch root).

| Mutant | Result |
| --- | --- |
| improved: `if weight_kg > 20: cost += 10` | SURVIVED, 1208 passed |
| original: the same surcharge (the pinned-case run) | SURVIVED, 1208 passed |
| improved: `return min(total, 100)` (weight cap) | SURVIVED |
| improved: `return max(total, 0)`, and `abs(item["qty"])` (negative quantity) | SURVIVED |
| improved: `if is_member is True:` (truthy `1` or `"yes"` stops discounting) | SURVIVED |
| improved: `order["country"].upper()`, and `.strip()` (`"us"` becomes domestic) | SURVIVED |
| improved: `order["weight_kg"] = weight_kg` (mutates the caller's order; review L1-31 praises purity) | SURVIVED |
| improved: `abs(order["subtotal"]) > ...` | SURVIVED |
| improved: threshold `100.005` | SURVIVED (trivial) |

Killed, as they should be: `>=` threshold, `sum()`, `math.fsum`, `return 0.0`, discount distributed over the terms, double
rounding, threshold 249, in-place sort of the items; and on the original a changed rate, a dropped `not express` on L28, `>=`.
Two survivors are equivalent mutants and not findings (`total = 0.0`, `MEMBER_DISCOUNT = 1 - 0.1`).

Suggested fix: add `[(30.0, 1)]`, `[(150.0, 2)]`, `[(1.0, 0)]`, `[(2.0, -1)]` to `ITEM_SETS`; add `"us"` and `" US"` to `COUNTRIES`;
add `-5` to `SUBTOTALS`; run the member axis over `[False, True, 0, 1]`; compare `copy.deepcopy(order)` before and after each call.
One literal pinned case above 20 kg covers the original run.

**P3. minor | Write-up "Why it matters", paragraph 1, and Review L23 | the drift scenario assumes two promotions must move together.**

"If the business extends free standard shipping to Canada, someone will update line 28 and miss line 23." Line 23 is "members
ship free" and line 28 is "orders over 100 ship free": two promotions that share an eligibility predicate. A request to extend
the threshold promotion to Canada correctly touches only line 28. A sharp reader will object.
Suggested rewrite: "The duplicated condition is one decision, which lanes can ever ship free, written twice. When that decision
changes (say Canada standard becomes eligible), lines 23 and 28 must both change, and nothing in the code says so."

**P4. minor | Improved version | `MEMBER_DISCOUNT = 0.9` names a multiplier as a discount.**

Read alone, the constant says 90% off. This library teaches Mysterious Name, and the gold's names get copied.
Suggested: `MEMBER_PRICE_FACTOR = 0.9`, used as `cost * MEMBER_PRICE_FACTOR` (the float operation is unchanged).

**P5. minor | "one that is missed raises instead of mispricing" | true for every old call shape; three of five raise a bare `KeyError`.**

Probe: `(o, True, False)` and `(o, express=True)` raise `TypeError`; `(o, True)` raises `KeyError: True`; `(o, False)` raises
`KeyError: False`; `(o, "express")` raises `KeyError: 'express'`. This also holds for US orders over 100. No change required.

### Held up

- Numbers: `12.0 + 6.75 * 1.5` is exactly `22.125` and `round` gives `22.12`. The loop total for 3.45 + 9.25 + 2.95 is
  `15.649999999999999`, priced 35.47; `sum()` gives `15.65`, priced 35.48, on 3.13.3. `22.25 * 0.9` is `20.025000000000002`, as
  the harness comment says.
- Types: the free paths return the int `0` in both versions, paid paths a float. Neither version mutates the order.
- Swapped flags: `calculate_shipping(o, False, True)` returns 0 where `(o, True, False)` returns 15.0, as the write-up says.
- Django `TextChoices`, `StrEnum` and `(str, Enum)` countries price the same in both versions.
- All line references match `npm run lines -- py-mid-017`: Q1 23, 24, 26; Q2 28; review L1, 2-4, 6-20, 23, 22-29, 24, 31; prose
  6-20, 23, 28, 2-4, 24, 29.
- Questions: Q1 and Q2 each have one defensible answer. Q3's "data only" claim matches the improved code. Title, context and code
  carry no tell.
- Citations: Fowler 2nd ed. "Remove Flag Argument" and Feathers chapter 13 (characterization tests) are right from memory, not
  re-fetched. The `sum()` change is confirmed by execution; the docs' "Changed in version 3.12" note was not re-fetched.

---

## react-mid-006

### Findings

**R1. major | Q1 key "No" and Review L16-19 `nit` | the component brings back a list it had already hidden, and a learner who calls that a bug is marked wrong.**

Probe (vitest and jsdom against `original.tsx` in the scratch root, passing assertions): render `"spr"` and resolve with Spruce
Grove; rerender `""` (list hidden); rerender `"be"` with its request pending. The list shows `['Spruce Grove']` again, the button
is clickable, and `onSelect` receives the Spruce Grove place. It stays until the `"be"` request settles; there is no timeout.

The review knows this ("they reappear briefly if the term goes short and then long again") and files it as a `nit`, justified by
"avoids flicker". Avoiding flicker justifies keeping results while a term is refined. It does not justify restoring results the
component had already taken down, for a term the user abandoned. Many reviewers would request a change here.

The race handling is correct (see Held up). The problem is that the gold clean exemplar carries a behavior that its own review
needs its longest comment to excuse, and that Q1's key leaves no room for a learner who spotted it.

Two ways out:

- Preferred: remove it from the code so the trap is about one thing. Store the term with the results
  (`useState<{ term: string; places: Place[] } | null>(null)`, write `{ term, places: results }`) and derive
  `const visible = searchable && result?.term === term ? result.places : []`. This drops keep-previous altogether; the
  "characterization" test and the L16-19 comment change with it.
- Cheaper: keep the code. Add to Q1's explanation: "The list can show the previous term's suggestions while a request is pending,
  including after the box was cleared. That is a product decision covered in the review, not a late write." Relabel the L16-19
  comment `design` and put the reappearing case first.

**R2. major | Q3 | the model answer depends on a starting state the prompt does not give.**

Prompt: "A request for `"be"` is in flight when the user clears the box and then types `"spri"` ... What is rendered at that
moment?" Answer: "Nothing ... `places` is still empty." That holds only if no earlier lookup completed.
Probe: `"ber"` resolved with Berlin, then `"be"` (pending), `""`, `"spri"`, then the `"be"` response lands. Rendered: `['Berlin']`.
A learner who understood the L16-19 comment can defensibly answer "whatever was stored before".
Suggested prompt: "The component has just mounted with `"be"`, and that request is still in flight when the user clears the box
and then types `"spri"`. ..." Suggested answer: "Nothing. No response has been applied yet, and this one is not applied either,
because ..."

**R3. minor, pattern risk major | Code L26-27 | a blank line was deleted to fit the 40-line "short" bucket.**

Commit `1003080` reformatted the button to prettier's three-line form (+2 lines) and removed the blank line between the effect
and `const visible` (-1). The block went from 39 to 40 lines, the cap for the slot's `length: short`; with the blank line it is
41 and the slot check fails. It is now the only place in the file where a hook block runs straight into render logic, while L12
keeps its blank line. Prettier never restores a deleted blank line, so every writer can do the same. Dense code then costs
readability and, when the squeeze sits next to a defect, becomes a tell.
Suggested fix: restore the blank line and move this gold slot to `medium`, or cut a line of real code. Pipeline fix: count
non-blank lines for the bucket, or give buckets a two-line tolerance.

**R4. minor | Write-up "What to notice", the paragraph starting "Second" | "React calls it before running the effect for the next `term` and once more on unmount".**

Reads as if one cleanup runs twice. Each run's cleanup runs exactly once.
Suggested: "React calls a run's cleanup before it runs the effect for the next `term`, and calls the last run's cleanup on unmount."

**R5. minor | harness | survivors that do not touch the lesson.**

Command: `node .cache/council-gold2a/mut_react.mjs`. 15 of 20 mutants are killed, including every guard, cleanup, scope, deps,
trim, threshold and derive mutant, an `isMounted`-ref rewrite and a module-level flag. Survivors:
`searchPlaces(term.toLowerCase())` (every test term is lowercase), `setPlaces(results.slice(0, 2))` (every fixture has two
places), `key={i}`, no `aria-label`, no `type="button"`. One mixed-case term and one three-place fixture close the first two.

### Held up

- Race handling: out-of-order success, out-of-order failure, clear then late response, unmount (success and failure), StrictMode
  double run including a rejected discarded run, A to B to C to A with a stale success and a stale failure landing after the
  current response, a new `onSelect` identity and surrounding whitespace causing no refetch. All correct in my probe and in the
  harness (11 tests). No unhandled rejection, no React warning.
- No synchronous `setState` in the effect; deps `[term, searchable]` are complete, so `gold-b` finding 1 is fixed. Not re-run
  through `eslint-plugin-react-hooks` (not installed): verified by reading only.
- Every line reference matches `npm run lines -- react-mid-006` after the reflow: Q1 14, 15, 18, 21, 23-25; Q3 14; review L15-25,
  L16, L20-22, L27 and its "line 14", L16-19, L30-38; prose 15, 18, 24, 23-25, 27.
- Praise comments are accurate: the per-run flag (module-level and ref variants fail the ordering tests), the guarded failure
  path (an unguarded catch fails 2 tests), one render on clear.
- Q2 has one answer under either arrival order. Q1's three distractors are real misreadings, each refuted by a harness test.
- Write-up claims on abort versus ignore, the `isMounted` ref and TanStack Query keying are correct. The two React docs sections
  were fetched by the previous reviewer; I did not re-fetch them. The MDN title is from memory.
- A synchronous throw from `searchPlaces` escapes the effect. Not a finding: the client's contract is a promise.

---

## Lessons for the writer brief

1. "Behavior preserved" covers failures. An early return or a short-circuit changes which malformed inputs raise. Evaluate what
   the original evaluates, or name the difference. Every smell harness has at least one `raises` assertion taken from the original.
2. Grid ranges go past every plausible threshold, not only the ones in the code: a value ten times the typical one, zero, a
   negative, and truthy non-bool flags where the original accepts truthiness. Ask which rule someone could add or drop without
   the grid noticing, and add that case.
3. If the review praises a property (pure, no mutation, idempotent), the harness asserts it.
4. A clean snippet has no comment that has to excuse observable behavior a user could report. Fix the code or change the kind.
5. Every scenario question states its starting state ("just mounted", "no earlier request completed"). Re-answer each question
   under the worst prior history the code allows.
6. A drift argument names a change that really requires both edits. Two rules that share a predicate are not one rule.
7. Never delete blank lines to hit a length bucket. Report the mismatch in NOTES.md. The pipeline should count non-blank lines
   or allow a tolerance, or this recurs.
8. "Is there a bug here?" must not identify traps. Today it appears only in `react-mid-006` (`grep -rn "Is there a bug" content/`).
   If only clean traps carry it, the prompt reveals the kind before reveal. Put the same prompt on a share of bug snippets (a
   "Yes: ..." option correct) and of smell snippets ("No" correct).
9. Constants are named for what the number is: `0.9` is a factor, not a discount.
