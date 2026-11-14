# Improvement council: content adversary (teaching value)

Reviewer lens: line by line, is each element the best teaching material it can be, and is it safe for 800 writers to copy?
Repo at `b44c9f0`. Read first: `docs/spec.md`, `docs/authoring.md`, `docs/amendments.md`, `review/council/gold-a.md`,
`gold-b.md`, `gold-recheck-a.md`, `gold-recheck-b.md`. `npm run validate` gives 4 snippets, 0 errors, 0 warnings. I did not
re-run the harnesses: correctness is not this pass's goal, and nothing below depends on a new run. Line references are
`file:line` in the `.md` file. `Lnn` means the numbered code line, as the snippet's own review uses it.

Tags: **[cut]** remove, **[change]** rewrite, **[add]** missing, **[keep]** do not touch (and why, so a later pass does not "fix" it).

## Verdict

All four are correct, realistic and far better than typical generated content. The reading-path sections ("What to notice")
in ts-mid-001, react-mid-006 and node-senior-008 are the best thing in the set and should be copied as they are.

But the set has been through four adversarial correctness rounds, and it shows. Every round's findings went into the text the
learner reads, never into NOTES.md or the harness. The result is content tuned to survive reviewers, not to teach. Four
patterns are worth fixing before the pilot, because writers copy whatever the gold does:

1. **Forensic caveats in learner prose.** py-mid-017's Improved version spends three paragraphs (about 170 words) on exception
   preservation, down to "a country that cannot be hashed, such as a list". node-senior-008's alternatives explain how Express
   percent-encodes a tab. These are true, but they belong in the harness notes.
2. **Every write-up is at or near its word cap.** By my rough count py is about 700 of 700, react about 700 of 700, node about
   1,000 of 1,000 and ts about 630 of 700. The same point is made in three to five places: in a question explanation, a
   review comment, the write-up and a takeaway.
3. **Question craft has regressed under the kind-neutral rule.** Two line questions are now free points. Two later prompts
   name the line that an earlier question asks for, which breaks A5's "no prompt may answer another question". In four of
   five MCQs the key is the shortest option, or the only one with no "because" clause.
4. **The set covers too little of the library.** There is no junior gold, though junior is 300 of 800 snippets. There is no
   non-trap clean gold, no JavaScript (ESM) Node gold, no long-bucket gold and no testing-topic gold.

None of the four needs replacing. The detailed answer is in (c).

### Past fixes that are incomplete

- **ts-mid-001 `bug_class: short-circuit-mistake`** (gold-recheck-b ts #4) is still in place (`ts-mid-001.md:12`). The Verdict
  card shows "Bug class: short-circuit-mistake", and the snippet has nothing to do with short-circuiting. The replacement
  Go deeper item, MDN "Operator precedence" (`:151`), is also off-topic: the code is fully parenthesized, so precedence plays no part.
- **A5 "no prompt or option may answer another question"** is broken by the rechecks' own suggested rewrites:
  ts Q3 says "leaving line 25 alone" (`ts-mid-001.md:69`) and Q2's key is 25. node Q3 says "Suppose line 29 tested"
  (`node-senior-008.md:126`) and Q2's key is 29.
- **"MCQ options state outcomes, not reasons or line numbers"** (gold-a lesson 7) is broken in react Q1 option 3
  (`react-mid-006.md:69`, which names line 13 and a reason) and in react Q2 options 1, 3 and 4 (`:75`, `:77`, `:78`).
- **The kind-neutral rule is misfiled.** The three content rules added by the recheck (kind-neutral prompts, errors as
  behavior, no compression) sit under "## A6. Progress merge semantics" (`docs/amendments.md:78-81`), which is about app sync.
  A writer skimming for content rules will skip them. Move them under A5 or into a new A7.

---

## py-mid-017: Shipping cost calculator (smell)

### Title, context, code

- **[keep]** Title (`:3`) and context (`:14`) are neutral and realistic.
- **[keep]** The code (`:21-51`) is byte-identical to the spec and frozen. It is a fair mid smell.
- **[add] (guidance, not an edit)** It sits at the easy end. A strong engineer sees the repeated `if express` shape in
  about five seconds. The non-obvious findings (the int `0` against float return, and the predicate written twice) are what
  make it mid. The writer brief should say so, or the 280 smell snippets will all be "spot the obvious shape" exercises.
  See (a).

### Questions

- **[change] Q1 (`:56-62`). The key "Nothing" is the shortest option, and the question does not exercise the primary smell.**
  As written it is a branch trace, and its options mix descriptions with a price. Rewrite it so that reading the positional
  flags is the skill under test:

  ```
  ### Q1 mcq
  A US order has a subtotal of 40 and weighs 2 kg in total. A call site reads
  `calculate_shipping(order, False, True)`. What does it return?
  - [ ] `15.0`
  - [ ] `6.5`
  - [ ] `5.85`
  - [x] `0`
  > `False` is `express` and `True` is `is_member`, so this is a US member on standard shipping, and line 24 makes it free.
  > Reading the flags in the other order gives US express for a non-member, `12.0 + 2 * 1.5 = 15.0`. Missing the
  > membership gives `6.5`, and applying the member discount instead of the free rule gives `5.85`. You had to look at the
  > signature to answer, which is the cost the review comment on line 1 describes.
  ```

  Each distractor is a real misreading, the options are uniform in shape, and the question teaches Flag Argument.
  (Values: `5 + 2 * 0.75 = 6.5`, `6.5 * 0.9 = 5.85`.)
- **[keep] Q2 (`:64-67`).** One defensible line, a neutral prompt, and an explanation that carries the duplication lesson.
  Its weakness is structural: the more natural question, "which two lines state the same rule", cannot be asked, because a
  `line` answer must be one contiguous range of at most 5 lines and 23 to 28 spans 6. See (b): a line question should be
  able to accept a set of lines.
- **[change] Q3 (`:69-72`).** "What structure would let the same request be met by adding data only" gives away "table" and
  assumes the current structure falls short, which goes against A5's kind-neutral rule. The 50-word model answer makes two
  claims and is hard to self-grade. Rewrite:
  > Product wants an "EU" zone with its own standard and express rates. List what you would add or edit in this function
  > to support it.
  > `answer: A new elif for the EU countries, with its own nested if express / else and two new rate formulas.`

  Then put the table idea in the explanation ("in the improved version the same request is one Zone member, one RATES row
  and the country entries, with no new branches"). If you want the design half kept, give it a rubric line (see b).

### Review

- **[change] L2-4 `design` (`:77`) contradicts the write-up.** "What to notice" (`:93`) tells the learner the weight loop "is
  ordinary ... Skim those". The comment's reason, that the cart preview and checkout share one definition, is speculative:
  both callers already reach the weight through this one function. Downgrade it and give it the real reason:
  > `L2-4 | nit | Weight is an input to pricing, not part of it. Moving the loop into total_weight_kg(order) leaves this
  > function holding only pricing decisions, which is what lets the table version stay short.`
- **[change] L23, L22-29 and L24 (`:79-81`) are three threads on one eight-line block.** On the annotated copy they stack
  under lines 23, 24 and 29. Together with Q2's explanation, "What to notice" paragraph 1, "Why it matters" paragraph 1 and
  Takeaway 3, the duplicated-predicate point is made five times. Keep L23, which names the concept. Shorten L22-29 to the
  split-phase advice only, and cut its middle sentence ("`cost` is computed, then overwritten..."), which walks the code.
- **[change] L1 (`:76`) and "Why it matters" paragraph 2 (`:100`) say the same thing in nearly the same words** ("cannot be
  read without opening this file", "swapped ... still runs"). Keep it in the review. In the write-up, state the general cost
  in one sentence and drop the repeat.
- **[keep]** L6-20 ("data dressed up as control flow"), L24 (an inconsistent return type, deliberately parked), L31 (a concrete
  in-domain half-cent example) and the purity praise are all accurate, well-toned, and make good models.

### Write-up

- **[keep]** Verdict (`:87-88`) and the "what you did not need to read closely" paragraph (`:93`). Telling the learner what to
  skim is rare and valuable. Make it a pattern in the brief.
- **[cut]/[change] Improved version prose (`:103-107`).** About 170 words of preservation detail come before the code. Rewrite
  it to about 60:
  > Behavior is preserved: the same float operations in the same order, the same `round()`, free shipping still the int
  > `0`, and a malformed order (a missing `subtotal`, an item without `qty`) still raises `KeyError`. The signature changes:
  > `express` becomes `speed`, and `is_member` is keyword-only. Every call that passed a flag changes in the same commit,
  > and a missed one raises instead of mispricing.

  Move the unhashable-country and lazy-evaluation detail to `verify/python/py-mid-017/NOTES.md`.
- **[change] Improved code (`:143-155`). It computes `cost` (`:147`) and then throws it away on the free path (`:152`),** only so
  that a weight that cannot be multiplied raises the same `TypeError`. This contradicts the review's advice that "free
  shipping returns early", and it teaches writers to bend the code to preserve accidental exceptions. Preferred: keep
  `over_threshold` where it is, since a missing subtotal is a realistic error worth preserving. Move the rate lookup and
  `cost` below the free-shipping return, and add one clause to the prose: "an order that ships free no longer multiplies
  its weight, so a weight of the wrong type raises only on paid orders." If the orchestrator keeps the eager form, the code
  needs a one-line comment saying why `cost` is computed first. Otherwise a careful learner will flag it as dead
  computation, and the gold will mark them wrong.
- **[change] `RATES` holds tuples explained by a comment (`:126-131`).** A library that teaches Comments as Deodorant and
  Primitive Obsession should not use them in its own gold improved code. Use
  `class Rate(NamedTuple): base_fee: float; per_kg: float`. Unpacking and the float operations are unchanged.
- **[keep]** The post-code paragraph on `sum()` changing totals since 3.12 (`:158`). It is the most transferable lesson in the
  write-up: an "obviously equivalent" rewrite is not.
- **[change] Takeaway 4 (`:164`)** is three sentences. Make it one: "A refactor preserves what a caller can observe: values,
  types and errors. Park the fixes you spot, and let a test against the old code prove the rest."

---

## ts-mid-001: Conversation mute settings (bug)

### Title, context, code

- **[keep]** Title (`:3`) and context (`:14`). The bug line is realistic, and the null guard that makes it look careful
  (`:45`) is a superb trap.
- **[change, optional] The line 3 doc comment (`:23`) is still the answer key.** gold-a #2 asked that it not be the only
  comment, and two more now sit beside it. But "Meaningless while `muted` is false" is the only sentence in the file that
  states a rule a reader must obey, and the reading path starts from it. That fix is formally done and teaches the same
  thing as before. A stronger version would give the state a reason in code to keep `mutedUntil` after unmute, so the
  contract does not have to be written down. If that is too much, leave it, and add a brief rule: "an invariant comment
  must not be the only rule-stating comment in the file."

### Questions

- **[change] Q1 (`:56-61`) is effectively a coin flip.** "It throws, because the state is no longer valid" (`:60`) is a joke
  option in the spec's sense: nothing in the file can throw. A test-wise learner also knows that an elaborate unmute
  scenario points to the surprising answer. Make it a `multi` over states, so the learner has to evaluate the predicate
  the way the write-up teaches:

  ```
  ### Q1 multi
  For which of these does `shouldNotify` return `false` for a message at 11:00 that does not mention the user?
  - [x] Muted for 8 hours at 09:00
  - [x] Muted for 8 hours at 09:00, unmuted at 10:00
  - [ ] Muted with no end time at 09:00, unmuted at 10:00
  - [ ] Muted for 1 hour at 09:00
  > Evaluate line 25 one alternative at a time. ... (the current explanation, plus one clause per control case)
  ```

  This includes control cases, cannot be gamed, and stays kind-neutral. On a correct implementation only the first option
  would be keyed.
- **[change] Q2 (`:63-66`) is a free point.** After the neutral rewrite, "which line computes the muted or not-muted answer"
  can only be line 25, since `isMuted` has one computing line. That is lookup, not reading. In a 32-line snippet this is
  hard to avoid. Accept it, or see (b) on locking question order: once Q1 is answered, Q2 can ask the diagnostic question
  ("which line would you change so the second state in Q1 notifies?").
- **[change] Q3 prompt (`:69`), "leaving line 25 alone", gives Q2's answer.** Write "leaving `isMuted` unchanged" instead.
  The 60-word model answer (`:70`) is also dense. Rewrite:
  > `answer: Different: states made by the new unmute now read as not muted. Same: any other { muted: false, mutedUntil:
  > <future> }, from another writer or saved before the change, still reads as muted. The change repairs one producer;
  > isMuted still ignores the flag.`

### Review

- **[keep]** L25 `bug`, L20 `question`, the L15-30 praise ("reproduced in a three-line test with no fake timers" is a model
  of praise that teaches) and L29 `question`. The severities are right and the tone is right.
- **[change] L3-4 `design` (`:77`) holds the deepest lesson, and the write-up never develops it.** That lesson is to make the
  meaningless state unrepresentable. Add a second code block after the fixed file under "Fixed version": the three-case
  union and a five-line `isMuted` over it, marked as a follow-up that changes callers. It costs about 30 prose words, and
  the cap allows it.

### Write-up

- **[keep]** "What to notice" (`:86-100`). "Do not accept the sentence; take each alternative alone" and the paragraph on why
  the null guard makes the code look careful are the best teaching in the set. "Why it matters" (`:102-105`) is a model:
  a concrete user, a silent failure, and why the bug does not reproduce.
- **[change] Takeaways 1 and 2 (`:145-146`) say the same thing.** Merge them: "Read an `||` one alternative at a time. A
  guard that sits in only one alternative protects only that one, so a flag that gates another field belongs outside:
  `flag && (a || b)`." That frees a slot for the union idea: "If a combination of fields is meaningless, try to make the
  type refuse it."
- **[change] Go deeper (`:151`).** Replace MDN "Operator precedence" with something about the actual mechanism: illegal
  states and type design. For example, Scott Wlaschin, *Domain Modeling Made Functional*, on making illegal states
  unrepresentable (check the chapter title before citing it). Keep the TypeScript Handbook "Narrowing" entry.
- **[change] Front matter `bug_class` (`:12`)** needs the orchestrator to decide (the slot plan says `short-circuit-mistake`).
  Add a boolean-logic class (for example `unguarded-alternative`, which is already a tag) or reassign the slot. As it
  stands the verdict card teaches a wrong label.

---

## react-mid-006: Place suggestions list (clean trap)

### Title, context, code

- **[keep]** Title, context and code. After the term-keyed rewrite it is genuinely clean, and it fits the slot. The pairing
  of the ignore flag and the term key is good material: each closes a hole the other leaves, and Q2's third distractor
  tests exactly that.
- **[add] L27 praise (`:92`) should own its trade-off.** With `result?.term === term`, the list empties on every debounced
  change and returns when the next response lands. Some reviewers would ask for stale-while-loading, and a learner who
  notices the blink should find it acknowledged. Append: "The trade-off is a list that empties while the next term loads;
  keeping the previous places visible would need an explicit 'still loading' state, not a looser check here."

### Questions (490 words in all, more than the review)

- **[change] Q1 (`:65-71`).** It is an mcq built from non-exclusive scenarios plus "In none of these cases". That is a `multi`
  forced into an mcq, because `multi` needs at least one `[x]`. The key is the shortest option. Option 3 (`:69`) carries a
  reason and a line number ("the early return on line 13 registers no cleanup..."), which breaks the outcome-only rule and
  hands the learner Q3's premise. Rewrite it as a `multi` with a positive control:

  ```
  ### Q1 multi
  Which of these responses does the component pass to `setResult`?
  - [x] The response for the term currently in the box
  - [ ] A response for an earlier term that lands after the current term's response
  - [ ] A response that lands after the component has unmounted
  - [ ] A response for "be" that lands after the box was cleared and "spri" typed
  ```

- **[change] Q2 options (`:75-78`).** The key, "The `"spri"` places", is the only option with no reason clause and the shortest
  by far. Give every option the same shape, either outcome only ("Nothing" / "The spr places" / "The spri places" / "The spr
  places, then nothing") or a reason on each. The question itself is the best in the set.
- **[cut] Q3 (`:81-84`).** After the Q1 rewrite it re-tests option 4. Its prompt has to explain the misconception before
  asking about it ("returned on line 13 without a cleanup function"), and its 70-word model answer is the hardest in the set
  to self-grade. Its lesson ("a cleanup belongs to the run that started the work") is already one sentence in Q1's
  explanation. This cuts about 150 words.

### Review

- **[keep]** L14-24 praise, L15 `question` (the "Not blocking: ..." closer is a good model for marking non-blocking
  questions), L19-21 praise, and L30-38 `question` (accessibility weighed on a clean snippet, a pattern to copy).
- **[change] There are two threads on L19-21 (`:90-91`).** Merge them into one praise that ends with the logging question, or
  move the question to L20, so the two threads do not stack under one line.

### Write-up

- **[keep]** Verdict (`:97-98`). "What to notice" (`:100-109`): "between the response arriving and the state write, what
  knows that this request is outdated?" is a fully transferable question. "Why it matters" paragraph 2 (`:114`), "Flagging
  correct code has a cost too", is the key trap lesson and should be required in every trap write-up.
- **[cut] "Why it matters" paragraph 3 (`:116`, about 110 words)** and **"What makes this good" paragraph 1 (`:119`)** both
  restate abort against ignore. That point also appears in the Q1 explanation, review L15 and Takeaway 3: five places in
  all. Keep the version in "What makes this good" (the "abort is the weaker guarantee" argument is the original insight),
  and cut paragraph 3 to one sentence: "Line 27 decides what is shown, and the flag decides what is stored; neither replaces
  the other."
- **[change] Takeaways (`:126-130`).** There are five, and the spec's quality bar says 2 to 4 (authoring.md allows 5: pick one
  rule). Drop Takeaway 3, which repeats the abort point, and keep the other four.
- **[change] `est_minutes: 5` (`:15`).** The reveal alone is about 1,500 words. Either define `est_minutes` as "read and
  answer, excluding the reveal" in authoring.md, or raise it.

---

## node-senior-008: Single sign-on handlers (security bug)

### Title, context, code

- **[keep]** Title, context and code. It is the most realistic of the four. The 80 lines of correct OAuth around one wrong
  line is exactly the senior skill of not being distracted by competent code. The context was diluted per gold-recheck-b
  #5 and is fine.

### Questions

- **[keep] Q1 (`:111-118`).** It is the best question in the set: a five-way `multi` whose correct options include two "look
  dangerous but are safe" values. Learners have to check both directions, and the key cannot be gamed.
- **[change] Q2 (`:120-123)` is a free point.** Only one line compares `returnTo` with the origin. Make it ask the learner to
  follow the method the write-up teaches (start at the sink):
  > Start from the redirect on line 85. Which line makes the final decision about the URL that redirect sends?
  > `answer: 29`

  It is still kind-neutral, still locates the bug, and now needs a trace.
- **[change] Q3 prompt (`:126`), "Suppose line 29 tested...", gives Q2's answer.** Rewrite: "Suppose `resolveReturnTo`
  returned `returnTo` whenever `new URL(returnTo).hostname.endsWith('ledgerly.example')` holds, and the dashboard otherwise.
  Which value ends on a host other than `app.ledgerly.example`?"

### Review

- **[change] L21-25 praise (`:138`) praises ceremony.** gold-recheck-b already noted that the constant-time compare is not
  load-bearing here, because the requester supplies both values. A senior gold that praises `timingSafeEqual` where no
  secret is being timed teaches cargo-cult security. Rewrite:
  > `L21-25 | praise | The length check in front of timingSafeEqual is the detail people miss: without it, unequal lengths
  > throw instead of returning false. Constant time buys little here, since both values come from the same browser, but the
  > helper is safe to reuse where a secret is compared.`
- **[change] L78-81 `nit` (`:140`) has the wrong severity.** Answering an expired code with a 502, and logging nothing on the
  only failure path of a login flow, is an error-handling design issue at senior level, not a style nit. Change it to
  `design`. The severity scale will be calibrated against the gold, so this matters for 800 copies.
- **[keep]** L29 `security`, L36-38 `design`, L39 `question`, the L53-66 and L83-84 praise.

### Write-up

- **[keep]** "What to notice" paragraphs 1 and 2 (`:149-151`): start at the sinks, and "storage does not change who wrote
  it". Also "Why it matters" (`:156-158`). "The damage is borrowed trust, not a stolen token" is how severity should be
  scoped.
- **[change] "What to notice" paragraph 3 (`:153`, about 190 words).** Keep the mechanism sentence ("The origin string stops
  partway through the authority...") and two examples. Move the `:8443` and label-continuation examples to Q1's explanation
  or the takeaways. They are good facts, but the paragraph is now a list.
- **[change] Fixed version "Relative paths only" bullet (`:271`).** The material on Express percent-encoding the tab while
  passing the backslash is sink trivia. Keep: "the usual 'starts with / but not //' check is wrong, because the parser
  treats `\` as `/` and strips tabs; resolve with `new URL(returnTo, config.appOrigin)` and compare the origin." This cuts
  about 50 words.
- **[keep]** "Three deliberate details" (`:262-266`) and the alternatives list (`:268-274`). This is the model senior
  "alternatives with trade-offs" section. The `blob:` point is a real lesson, not forensic padding: a parse-based fix can
  accept what the string check refused.
- **[keep]** The takeaways (`:277-280`), especially #4 ("test a fix against inputs the old code rejected").

---

## Cross-cutting

### (a) Patterns that would cause harm if 800 snippets copied them

1. **Council caveats in learner text.** About 400 words across the set exist to pre-empt reviewers (py `:103-107`, node
   `:153`, `:271`, react `:116`). Copied 800 times, every write-up turns defensive, and the main lesson ends up competing
   with edge cases. Rule: the preservation claim takes at most 2 sentences plus named deliberate differences. Forensic
   detail goes in `verify/<lang>/<id>/NOTES.md`.
2. **Writing to the cap.** All four sit near the top of their band. Writers will treat the maximum as the target. Lower the
   gold to the middle of the band, or state an aim in the brief ("mid: aim for 450 to 550").
3. **One point, many homes.** Give each point one place. The review gives the local finding and the fix. The write-up gives
   the reading path, the cost and the principle. Takeaways generalize. A question explanation may say "see review L23"
   instead of restating it. Repetition counts against the word budget twice: the learner reads it, and the validator counts it.
4. **MCQ keys that are the shortest option, or the only one without a reason** (py Q1, react Q1 and Q2; ts Q1 has a joke
   distractor). Add a validator warning: the key is the unique shortest or longest option, or the options differ in
   whether they carry a "because" or ":" clause. Add a brief rule: every option has the same grammatical shape.
5. **Kind-neutral line questions that need no reading** (ts Q2, node Q2), and **later prompts that name the earlier key**
   (ts Q3, node Q3). The rule needs a craft test as well as a lint: "could a learner who skimmed only the function names
   answer this?"
6. **Self-graded short answers of 50 to 70 words that make several claims** (py Q3, ts Q3, react Q3). Learners will grade
   generously or give up. Cap the model answer at about 35 words, or add a rubric (see b).
7. **Praise for ceremony** (node L21-25), and **`nit` on real design issues** (node L78-81). Severity labels across 800
   snippets are calibrated from these four.
8. **Improved code bent to preserve accidental errors** (py `:147`). It teaches "compute everything eagerly" as refactoring
   practice. Scope A5's "errors are behavior" to errors a caller could plausibly depend on (a missing required field), and
   ask for the rest to be disclosed, not reproduced.
9. **Stacked threads on one block** (py L22-29, L23, L24; react L19-21 twice). On a phone these stack into a wall of cards. Brief
   rule: at most two threads may end within any three adjacent lines.
10. **Easy-shape smells.** If the only smell gold is a textbook nested-switch, the library's 280-plus smells will skew toward
    smells you can see in the file's outline. The brief should ask for a share of smells that need reading (Feature Envy
    across two functions, Temporary Field, Query and Modifier Combined).
11. **The invariant comment that makes the bug unique** (ts `:23`). This is still a cue a learner can learn to look for.
    See the ts section.

### (b) Schema additions, ranked by teaching value per authoring cost

| Rank | Addition | Verdict | Notes |
| --- | --- | --- | --- |
| 1 | **Per-option rationale for mcq/multi** (`- [ ] option` followed by `  > why a reader picks this and why it is wrong`) | **Add** | This is "common wrong answers and why", tied to the option the learner actually chose. The app shows the rationale for the picked option. It replaces the long single explanations that now try to refute every distractor at once (react Q1 `:71`, node Q1 `:118`). |
| 2 | **`false_alarm` for clean snippets** (the plausible blocking comment a reviewer would wrongly leave, and why it is wrong) | **Add** | react already has this inside "Why it matters" paragraph 2. Making it a field makes it required on every trap and renders it as a struck-through review card. It is the trap's core lesson. |
| 3 | **Smell and bug-class glossary** (one page per canonical name, written once, about 70 entries, linked from the verdict card) | **Add** | The canonical names already exist. A glossary stops 800 write-ups re-defining Flag Argument, and lets "Go deeper" point at the glossary entry plus one outside source. |
| 4 | **Short-answer rubric** (`must_mention:` 1 to 3 short bullets) | **Add** | It makes self-grading honest and lets the model answer shrink. |
| 5 | **`notice_first`**: one line range plus a clue of at most 20 words, highlighted first on the annotated copy | **Add** | This makes "what a reviewer should notice first" visible on the code itself, not only in prose. It is cheap, and the validator can check the range. |
| 6 | **Line question that accepts a set** (`answer: 23, 28`, any of them or all of them) | **Add** | It brings back the natural duplication question in py Q2 and suits "which lines repeat the rule" across the smell catalog. |
| 7 | **Question ordering / `after: Q1`** (a later prompt shows only once the earlier one is locked) | **Add (app plus schema)** | It lets bug snippets have a diagnostic line question without leaking before Q1 is answered. |
| 8 | **Second improved alternative with trade-offs** | **Guidance only** | Extra code blocks are already allowed. Make an `Alternatives` paragraph mandatory for senior (the spec already requires the discussion), with node `:268-274` as the model. No schema change. |
| 9 | **Related exercises** | **Derive, don't author** | Compute from shared smells, bug class or tags across languages. Writers would invent bad links. |
| 10 | **Difficulty rating** | **Skip** | Level already carries it, and an author's rating within a level is noise. Instead, define `est_minutes` (currently undefined, and react's 5 is clearly low). |
| — | **Commit a verdict before reveal** (the learner picks bug, smell or clean; the app records whether they were right) | **Add (app, no authoring cost)** | This is the strongest teaching lever not yet built. Trap snippets only teach if the learner has committed to "race condition" before seeing the answer. |

### (c) Should any gold be replaced or demoted?

No replacement is needed. My recommendations:

- **node-senior-008: keep, and make it the reference** for the review voice, reading paths and senior alternatives, once the
  L21-25 and L78-81 changes and the Q2 and Q3 rewrites are made.
- **ts-mid-001: keep**, the model for bug write-ups. Fix the `bug_class` and the Go deeper item, and rewrite Q1 to Q3.
- **react-mid-006: keep, but label it "trap" explicitly in `plan/gold.yaml`.** It is the only clean gold, and it is a trap.
  Two-thirds of clean snippets are not traps and need a "What makes this good" model about exemplary code, not a defused
  race. Without one, writers will make most clean snippets traps, and "suspicious but clean" becomes the tell.
- **py-mid-017: demote it from "the template" to "the format example".** Its code is frozen as the spec's worked example,
  so it cannot become subtler. Pair it with a smell gold whose issue needs reading rather than shape-spotting, in the pilot.
  Trim its Improved version prose either way.
- **Add golds for the gaps**, at least as pilot-checkpoint picks: one **junior** snippet (300 of 800, with no model for the
  250-to-450-word register), one **non-trap clean**, and one **Node JavaScript (ESM)** snippet (40% of Node, using the
  `javascript` fence and `.mjs` path, with no gold). One **long** (121 to 300 lines) snippet and one **testing-topic
  meta-test** would also help.

## Top recommendations, ranked

1. Strip council caveats from learner prose and move them to NOTES.md (py `:103-107`, node `:153`, `:271`, react `:116`). Set a
   word-count aim below the cap.
2. Fix the A5 cross-question leaks: ts Q3 "line 25" (`:69`), node Q3 "line 29" (`:126`). Move the A5 rules out of A6
   (`amendments.md:78-81`).
3. Even out the MCQ option shapes, and add a validator warning when the key is uniquely shortest or longest (py Q1, react
   Q1 and Q2, ts Q1).
4. Rewrite ts Q1 as a multi over states and py Q1 as a positional-flag trace, so the questions exercise the lesson.
5. Fix the node severities: L21-25 praise is ceremony, and L78-81 is `design`, not `nit`.
6. Cut react Q3, and make react Q1 a `multi` with a positive control.
7. Resolve ts `bug_class` and its off-topic Go deeper item, and add the discriminated-union follow-up code.
8. py improved code: return early before computing the rate, disclose the difference, and use a `NamedTuple` for rates.
9. Schema: per-option rationale, `false_alarm` for traps, a glossary, a short-answer rubric. App: commit a verdict before
   reveal.
10. Fill the gold gaps (junior, non-trap clean, Node ESM), and demote py-mid-017 to the format example.
