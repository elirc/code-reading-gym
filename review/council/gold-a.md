# Quality council, gold review A: py-mid-017 and ts-mid-001

Reviewer: adversarial council member (did not write either snippet). Date: 2026-11-09.
Probe scripts and mutant harness copies: `.cache/council-gold-a/` (git-ignored). No file under content/, verify/, src/, scripts/, plan/ or docs/ was edited.

Baseline: `npm run verify -- --only <id> --no-cache` and `npm run validate -- --only <id>` pass for both snippets.

| Snippet | realism | correctness | teaching | writeup | verdict |
| --- | --- | --- | --- | --- | --- |
| py-mid-017 | 4 | 3 | 4 | 3 | fix |
| ts-mid-001 | 3 | 5 | 4 | 4 | fix |

Neither needs a rewrite. Both have issues that will be copied 800 times if left in the gold.

---

## py-mid-017 (Shipping cost calculator)

### Cold read (code block only)

- Verdict: smell. Works as written.
- Found: two boolean parameters; three copies of the `if express` split with only numbers differing (a rate table); `country == "US" and not express` written on two lines; bare numeric literals; float money with `round()`; return type is `int` 0 on the free paths and `float` otherwise; order is a dict reached into for weight.
- Tells: none. Reads like real legacy code. Small realism doubt: a Django storefront would normally pass a model, not a dict with `order["items"]`.

### Line references

All review ranges and question lines match the numbered code (def = 1, `return` = 31). One loose reference: Q1's explanation says "Line 23 zeroes the cost"; line 23 is the condition, line 24 is the assignment.

### Issues

1. **major | Improved version + "Behavior is preserved except for the move to `Decimal`" | the gold bundles the behavior change its own review says to ship separately, and understates it.**
   Review L31 says "That's a behavior change, so ship it separately from the refactor" and the write-up says "which you would land as a separate commit", yet the improved code is the bundled version. The size and direction of the change are never stated.
   Evidence (`.cache/council-gold-a/probe_py.py`): 20 of the harness's 400 grid cases differ between original and improved. Over 600,000 random orders, 3.6% (1-decimal weights), 3.2% (2-decimal) and 0.8% (3-decimal) differ. Every difference is an exact half-cent tie and in every one the improved price is one cent higher (for example US express 6.75 kg: 22.12 becomes 22.13). No non-tie difference was found.
   Fix: either make the improved version a pure float-preserving refactor and leave Decimal as the L31 question, or keep Decimal and state the change concretely ("exact half-cent ties now round up; about 3% of prices rise by one cent, e.g. 22.12 to 22.13").

2. **major | `verify/python/py-mid-017/test_snippet.py` | the characterization test is anchored on the improved version, not the original.**
   Expected values come from a third implementation inside the test (`exact_cost` + ROUND_HALF_UP), and the original is merely tolerated at ties. The comment "Expected prices come from the original implementation, recorded once" is untrue: nothing is recorded. The spec describes this harness as running original and improved and asserting equal results; it does not do that.
   Evidence: a refactor that keeps the original's exact float behavior (mutant `pyv/m1_float`) fails with 21 failures, including `test_grid_contains_half_cent_ties`, which hard-requires 22.13. So the one refactor that truly preserves behavior is rejected.
   The harness is tight against wrong refactors: ROUND_HALF_EVEN (26 failures), `>=` threshold (5), member-free-on-express (20), discount applied before base (180) all fail.
   On the tie tolerance: it is principled in scope (original only, exact ties only, downward only, and the probe confirms that is exactly where differences occur), but it is a tolerance where a recording should be. Fix: load both modules (`load_target(name="original")` already supports it) and assert equality everywhere except ties, with the tie cases pinned to the original's recorded values.

3. **major | Q3 prompt, Review L6-20, Why it matters | "a one-line edit / one-line change" is contradicted by the improved code.**
   In the improved version adding an EU zone takes a `Zone` member, two `RATES` rows (standard and express), a set of EU countries and a branch in `zone_for`: at least five lines in four places. Verified by reading the improved code; not run.
   Fix: say "one table entry per speed plus the country mapping, with no new branches in the pricing logic".

4. **major | Improved version vs Review L2-4 | the weight calculation disappears.**
   The review asks for a `total_weight_kg` *property* "so every caller gets the same answer". The improved `Order` has it as a plain stored field, so every caller must now compute it, which is the opposite. Evidence: the improved source has no reference to `items`; the harness computes the weight itself. The improved file is therefore not a complete replacement for the original.
   Fix: keep items on `Order` and derive the weight in a property, or drop the claim.

5. **minor | What to notice, paragraph 2 | the decision counts are wrong.**
   "the zone decision is made once, the speed decision three times". `order["country"]` is tested on lines 6, 11, 23 and 28; `express` on lines 7, 12, 17, 23 and 28. The same write-up says lines 23 and 28 test `not express`. Fix the counts or scope the sentence to the rate block.

6. **minor | Q2 | key accepts only 28, prompt is nearly symmetric.**
   Lines 23 and 28 are the two halves of the duplication; only the word "already" selects 28. A learner tapping 23 is marked wrong for seeing the right thing. Line 29 (`cost = 0` again) is also defensible. Fix: ask for the second place the function decides domestic standard shipping is free, or ask a question with one defensible line.

7. **minor | Review and write-up | inconsistent return type is never mentioned.**
   The free paths return `int` 0, the others `float` (probe: `['int', 'int', 'float', 'float']`). "Inconsistent return types" is in the spec's own catalog and the improved version quietly fixes it.

8. **minor | Review L31 | the example does not illustrate the stated mechanism.**
   `round(2.675, 2) == 2.67` (verified) is caused by binary representation (2.675 is stored as 2.67499...), not by half-to-even. An in-domain example of half-to-even exists: US express 6.75 kg gives exactly 22.125 and rounds to 22.12.

9. **minor | Improved version | proportion.**
   31 lines become 64, with two enums and two dataclasses. The spec's own bar is "don't turn 15 lines into three classes". Defensible here, but writers will copy the shape. The new API also rejects floats (`Decimal * float` raises TypeError, verified) and takes `is_member` keyword-only, so every caller changes; "behavior is preserved" should say the signature is not.

10. **minor | wording.** "Shotgun Surgery inside one function" stretches a term defined as edits scattered across modules. Review L1 asserts what call sites "read" though none are shown, and has "a `is_member`". Front matter lists three smells where the bar says one or two primary (the slot lists two).

### Questions answered independently

- Q1: Nothing (returns `0`). Key correct. Distractors plausible.
- Q2: I answered 23/28 as a pair; see issue 6.
- Q3: matches the model answer apart from the "one-line" premise (issue 3).

### Go deeper

- Fowler, *Refactoring* 2nd ed., "Remove Flag Argument" and "Split Phase": real, correctly named.
- Python docs, `decimal`, "Quick-start tutorial": real section.

### Reading path or line walk?

Reading path: signature, then shape, then repeated predicates, plus what to skim. Good model, once the counts in issue 5 are fixed.

---

## ts-mid-001 (Conversation mute settings)

### Cold read (code block only)

- Verdict: bug, line 23. `a && b || c && d` groups as `(muted && until === null) || (until !== null && until > now)`; the right alternative ignores `muted`, so `unmute` on a timed mute has no effect until the old expiry.
- No second bug found: expiry boundary, expired-but-flagged states, indefinite mute and unmute-after-expiry all behave.
- Tell assessment: see issues 1 and 2. I found the bug from line 23 before the comment mattered, but the file has two features that point at it.

### Line references

All correct (line 3 comment, 18 `unmute` body, 23 predicate, 27 mention bypass). The praise range L13-24 says `now` is a parameter "everywhere" but stops before `shouldNotify` (26-29), which also takes `now`.

### Issues

1. **major | Code line 23 | the defect line is the only line a formatter would change, and formatting it exposes the grouping.**
   Evidence: Prettier 3.9.9 with `--single-quote --print-width 100` changes exactly one line of the snippet, line 23, to `(state.muted && until === null) || (until !== null && until > now)`. The fixed version is left untouched. Most TypeScript repositories run Prettier, so as committed code this line is the odd one out, which is a layout tell and a realism cost.
   Options: (a) keep it and say in the context line that the repo has no formatter (weak); (b) ship the parenthesized form: the bug survives intact (mutant `t6_parens_same_bug` still fails the same three tests), it is arguably more realistic, and the lesson becomes "check every `||` alternative against the guard" rather than precedence trivia. Option (b) changes the slot brief's "lacks parentheses" and the headline, so it needs an orchestrator decision.

2. **minor (pattern risk major) | Code line 3 | the doc comment.**
   Doubt (a) resolved: with the sentence "Meaningless while `muted` is false" there is exactly one primary bug, because the contract makes `{ muted: false, mutedUntil: <future> }` a legal state and `unmute` correct. Without it the defect is shared between `unmute` and `isMuted` and Q3 has no ground to stand on. So the sentence is load-bearing.
   It is not a tell under the spec's definition (it does not point at the problem line, and the validator's tell lint passes), but it is the only comment in the file, it sits on the exact field involved, and the write-up's reading path starts from it. If 800 snippets copy "the one comment in the file states the invariant the bug breaks", comments become the answer key.
   Fix: keep the contract, but stop it being singular: give `mentionsMe` or `mute`'s `durationMs` an equally ordinary doc comment.

3. **major | Q1 options | the options give away Q2.**
   Two of the four options name "line 23" and the `&&` behavior. Q2 is the required line question that locates the bug, and Q1 has already told the learner where to look. Fix: options without reasons or line numbers (returns `true` / returns `false` / depends on whether the timer has run out / throws), with the reasoning kept in the explanation.

4. **major | Go deeper, third reference | the Prettier citation does not hold.**
   The Prettier "Rationale" page has no passage on clarifying parentheses or mixed operators (fetched: sections are Correctness, Strings, Empty lines, Multi-line objects, Decorators, Template literals, Semicolons, Print width, JSX, Comments and two disclaimers). The behavior itself is real (issue 1 evidence), so Review L23's "or let Prettier add the parentheses" is accurate; only the reference is wrong. Fix: drop it or cite the behavior without a page.

5. **minor | `verify/typescript/ts-mid-001/snippet.test.ts` line 18 | slightly too tight.**
   `expect(state).toEqual({ muted: false, mutedUntil: T0 + 8 * HOUR })` pins the stale timestamp. A correct fix that also clears `mutedUntil` in `unmute` (mutant `t1_fix_plus_clear`), which the review itself calls reasonable tidying, fails on that one assertion. The third test already covers the stored state, so the assertion can go.
   Otherwise the harness is well judged: the teammate's fix alone fails 2 tests, `>=` boundary fails, `return state.muted` fails, a wrong regrouping fails, and an equivalent guard-clause fix passes.

6. **minor | Review L13-24 praise | range should run to 28** (see line references).

### Claims checked and found correct

- Q1 key (`false`), Q2 key (23), Q3 model answer: all hold; Q3 is the strongest question of the six.
- "The three states a developer tries first all return the right answer": covered by the harness's passing tests on the original.
- TypeScript narrows `until` inside the parentheses, so the `!== null` guard can go: tsc strict passes on the fixed version.
- ESLint `no-mixed-operators`: deprecated in v8.53.0 with `@stylistic/eslint-plugin` named as the replacement, and its default groups flag `a && b || c` (from the ESLint docs page; rule not executed here).
- MDN "Operator precedence": real page.

### Reading path or line walk?

Reading path, and a good one: data contract, the one reader of both fields, group by hand, test each alternative against the contract, then find the writer that produces the bad state. The paragraph on why the null guard makes the code look careful is the best teaching in either snippet.

---

## Lessons for the writer brief

1. An improved version must be the change you would actually land. If the review says "ship separately", do not bundle it. Any behavior difference is stated with direction, an example input and rough frequency.
2. A characterization test takes its expected values from the original (recorded or compared directly), never from a re-implementation in the test. Check it by asking: would an exactly behavior-preserving refactor pass?
3. A bug harness should not pin incidental state that a different correct fix may change.
4. Every "one-line change" or count claim must be checked against the improved code and the numbered lines.
5. Run the snippet through the language's standard formatter. If the defect line is the only line that changes, or formatting reveals the defect, the snippet has a layout tell.
6. If a comment is needed to make the bug unique, it must not be the only comment in the file.
7. MCQ options state outcomes, not reasons or line numbers, so one question cannot answer another.
8. Line questions about duplicated code need a prompt under which exactly the keyed range is defensible.
9. Cite a reference only for something the cited page says. A true behavior with a wrong citation still fails "facts that can't be checked".
10. If the review asks for something (a derived property, a named concept), the improved version does that thing, and does not drop functionality the original had.
11. Illustrative examples should demonstrate the mechanism named in the same sentence, ideally with a value from the snippet's own domain.

## Not verified

- ESLint `no-mixed-operators` was checked against its documentation, not run.
- Fowler chapter names and the Python `decimal` section title are from knowledge, not fetched.
- The claim about what "most TypeScript repositories" do with Prettier is judgment, not measurement.
- How the app orders and displays questions (relevant to ts issue 3) was not checked in `src/`.
