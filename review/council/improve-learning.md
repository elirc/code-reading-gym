# Improvement council: learning science and teaching method

Reviewer lens: does the design build the skill it claims to build, which is reading unfamiliar code and
deciding, without hints, whether it holds a bug, a smell or nothing worth blocking on, and where?

Sources read: `docs/spec.md`, `docs/amendments.md`, `docs/authoring.md`, the four gold files under `content/`,
`src/lib/questions.ts`, `src/lib/library.ts`, `src/progress/types.ts`, `src/screens/Exercise.tsx`,
`src/components/Questions.tsx`, `src/components/Reveal.tsx`, `plan/slots.yaml` (counts only), and the earlier
council reports (skimmed so this one does not repeat them). Line numbers in content files refer to the
file. Line numbers quoted *inside* snippet code ("line 25") refer to the code block, as the app shows them.

## Verdict

The content is very strong: verified, realistic and honest about traps. The loop around it does not ask the
learner to produce the one judgment the app exists to train. Nothing has to be committed before reveal. 320 of
the 800 planned slots have no questions at all (`plan/slots.yaml`: 480 `questions: true`, 320 `false`), and on
the rest, "Reveal review" is the primary button from the first second (`src/screens/Exercise.tsx:257-261`). So
the learner never states a verdict (bug, smell or clean) or points at a line. As a result the app cannot tell
whether they found the issue, cannot catch a false alarm on a clean trap, and cannot schedule practice on what
they miss. Hindsight bias does the rest: an expert review read after the fact feels like something you knew.
The fix is cheap and comes first. Make one tap ("your call": verdict plus confidence, with optional flagged
lines) the gate to reveal, and record it. Then build concept-level re-testing and a signal-detection style
progress view on that record. Reduce the post-reveal reading load, and repair the two question types that
measure the wrong thing (line-tap shotgunning and binary self-grading).

## Keep

- **No hints, no kind, no annotations on the reading view** (`docs/spec.md:10`, `:17`). The unaided search is
  the skill. This is a desirable difficulty, and every recommendation below protects it.
- **Clean snippets and "looks wrong but is correct" traps** (`docs/spec.md:135`; 224 clean slots, 73 traps in
  `plan/slots.yaml`). Negative examples are what make category learning work (discrimination needs both
  sides), and they counter the "every exercise has a problem" response bias. They are the most valuable design
  decision in the spec. Today they are barely measured (see Add #5).
- **Random interleaved "Next exercise"** (`src/lib/library.ts:78-85`, a seeded shuffle over all kinds and
  topics). Interleaving beats blocking for learning to tell categories apart (the interleaving effect). Keep it
  as the default. Practice-mode kind/topic filters are fine as an opt-in form of blocked practice.
- **"Length must not predict kind", kind-neutral prompts, formatter-stable code** (`docs/amendments.md:63-67`,
  `:78-79`). These stop cue learning, where the learner learns the test instead of the skill. Keep enforcing
  them.
- **Correctness withheld until reveal** (`src/lib/questions.ts:25-31`, `src/progress/types.ts:138-143`). Grading
  each question as it is answered would leak the answer to the next one. Keep.
- **"What to notice" as a reading path** (`docs/spec.md:272`). This models an expert's process, not just the
  product: for example the advice to "take each alternative alone" in `content/typescript/mid/ts-mid-001.md:258`.
  It is the highest-value prose in the write-up.
- **"Why it matters"** (concrete cost) and **Improved/Diff/Original**. These are a worked example of the
  production step, and the motivation for it.
- **Trace questions** ("what does this return for X", `docs/spec.md:260`; e.g. `ts-mid-001.md:226-230`,
  `react-mid-006.md:74-79`). Predicting program state is retrieval practice on the exact mental model the
  learner needs.
- **The reflection note**: "What will you look for next time?" (`src/components/Reveal.tsx:374`) is a good
  prompt. Keep it, and see Add #9 for reusing it.
- **Harness-verified claims.** Wrong feedback is worse than none (`docs/spec.md:8`). Nothing below weakens it.

## Cut / change (ranked)

1. **Change: "optionally answer" becomes "make your call, then optionally answer"** (`docs/spec.md:7`, `:15`,
   `:18`; `Exercise.tsx:169-187`). Reveal should require one verdict tap: Bug / Smell / Looks fine. A quiet
   "Skip, just show me" link stays, and its use is recorded as "no attempt" so it never inflates stats. This
   draws on the testing effect, the generation effect and pre-testing: an attempt before instruction improves
   learning from the instruction even when the attempt is wrong. Design in Add #1.

2. **Change: the line question is shotgunnable.** It counts as correct when *any* of up to 5 picked lines
   falls in the range (`src/lib/questions.ts:5`, `:40-44`; `docs/spec.md:37`). In `py-mid-017` (31 lines,
   answer is line 28), picking the five lines that test the country (6, 11, 22, 23, 28) always scores. The
   same goes for `ts-mid-001` Q2 (answer 25) with the five logic lines 15, 20, 24, 25, 30. The 5-pick cap
   (added after `review/council/app-spec.md:126`) stops "select everything" but not "select the suspects".
   Change it so that **every** pick must lie inside the accepted range widened by one line. Score a hit with
   strays as "partly" (shown at reveal; counted as missed in stats). Keep the cap at 5 so the cap does not leak
   the width of the range.

3. **Change: the binary self-grade on short answers** ("I had it / I missed it", `Questions.tsx:220-228`).
   Gold model answers are multi-part, about 60 words with two claims in `ts-mid-001.md:239` and three in
   `py-mid-017.md:71`. Research on self-scoring of recall (Dunlosky and Rawson's line of work) finds that
   learners over-credit partial answers, and that scoring against the separate idea units of a model answer
   reduces this. Change: author a short answer as 2 to 3 `key:` points. At reveal the learner ticks the points
   their answer contained. It counts as correct only when all are ticked. Keep self-graded results out of the
   auto-graded accuracy figures, or show them separately.

4. **Cut the write-up word *floors*; keep the ceilings** (`docs/spec.md:270`, `docs/authoring.md:88`).
   Amendment A2 (`docs/amendments.md:35-38`) records a floor forcing two added paragraphs into the gold
   example. That is padding by rule. The post-reveal prose is already long relative to the task. Approximate
   prose word counts (write-up + review comments + question text) are about 1,380 for `py-mid-017` (31 lines
   of code, `est_minutes: 6`), 1,540 for `react-mid-006` and 1,680 for `node-senior-008`. At normal reading
   speed, the feedback takes as long as the exercise is estimated to take. Senior floors (600) run against the
   expertise-reversal effect: more capable learners gain less from long explanations and more from further
   problems. Proposed rule: ceilings of junior 350, mid 550 and senior 800; no floor; a reviewer flags thin
   reasoning instead of a script counting words.

5. **Change: say each point once** (the redundancy effect in cognitive-load theory). `node-senior-008`
   explains the "origin prefix continues into the host" mechanism in the Q1 explanation
   (`node-senior-008.md:253`), the Q2 explanation (`:258`), the L29 comment (`:270`), "What to notice"
   (`:288`) and the takeaways (`:413`). Authoring rule: the review comment owns the mechanism; the write-up
   explains the reading path and the consequence and refers back to it ("see the comment on line 29"); a
   question explanation is at most about 50 words and points to the comment. Add a ceiling to the existing
   minimum of 8 words (`authoring.md:70`).

6. **Cut the write-up "Verdict" subsection, or fold it into the verdict card.** The card already shows the
   kind and a revealing headline (`Reveal.tsx:264-271`). The two-sentence Verdict mostly restates the headline
   (`ts-mid-001.md:253` vs `:4`). Use the space to put **"What to notice" first** in the write-up.

7. **Cut the tags row from the verdict card** (`Reveal.tsx:272-280`). Tags repeat the smell names in
   kebab-case (`py-mid-017.md:9-10`: `flag-argument, repeated-switches` above `Flag Argument, Repeated
   Switches`), and sit next to the topic label and the smells/refactorings/bug-class list
   (`Reveal.tsx:281-302`). That is four metadata rows before any learning content. Keep tags for search only.
   Show the **one** primary concept, linked to its glossary entry (Add #8).

8. **Cut two question requirements that the universal call makes redundant.** "Clean trap snippets ask 'Is
   there a bug here?'" (`docs/spec.md:263`) duplicates the verdict tap. "Every bug snippet with questions
   includes one line question that locates the bug" (`docs/spec.md:262`, `authoring.md:71`) duplicates line
   flagging. Free those slots for trace and "what breaks if Y changes" questions, which test understanding
   rather than detection.

9. **Change: questions come after the call, not beside it.** Gold questions are scaffolds that point at the
   answer. `ts-mid-001` Q1 builds exactly the triggering scenario (mute, then unmute, then a message), and Q2
   says "In the 11:00 case from Q1, which line computes…" (`ts-mid-001.md:226`, `:233`). `react-mid-006` Q1
   puts the reasoning inside an option (`react-mid-006.md:69`). Opening them before forming your own view
   turns the "no hints" read into a guided one. Order the flow as: read, then your call (locked), then
   questions (a scaffolded second attempt), then reveal. The record then separates "found unaided" from "found
   with questions", which is the measure of the skill.

10. **Change: "Show kind before reading"** (`docs/spec.md:24`, `src/screens/Settings.tsx:138-140`). It removes
    the discrimination step entirely. Keep it as blocked practice for a first pass at a category, but when it
    is on, the verdict tap is skipped, and those snippets are excluded from hit-rate and calibration stats.
    Better still, retire it in favour of the practice-mode kind filter, which already serves "only smells
    today".

## Add (ranked by learning value per unit of effort)

### 1. "Your call" before reveal: verdict + confidence. Impact H, effort S

- **What:** a compact row in the bottom bar or side panel, before reveal: `Bug · Smell · Looks fine`, then
  `Guess · Leaning · Sure`. "Reveal review" is disabled until a verdict is picked. A quiet text link reads
  "Skip, just show me". With the show-kind setting on, the row is hidden.
- **Store:** `SnippetProgress.call?: { kind: Kind; confidence: 1|2|3; at: string; final?: true }` next to
  `answers` (`src/progress/types.ts:156-168`). It uses the same rules as answers: no correctness stored
  before reveal, monotone after (`docs/amendments.md:72-77`). A skipped call is stored as `call: { skipped:
  true }`.
- **At reveal:** the verdict card leads with "You said **Smell** (sure). It's a **bug**." Correctness is
  exact, since `kind` is ground truth, and needs no authoring.
- **Why:** testing effect, generation effect, pre-testing; it defeats hindsight bias. It also turns every one
  of the 224 clean slots into a measurable false-alarm opportunity.

### 2. Flag lines (and optionally comment) before reveal; compare thread by thread. Impact H, effort M

- **What:** during the read, tapping a line number (already a highlight, `docs/spec.md:643`) adds a flag:
  severity from `bug / smell / question`, plus an optional one-line comment ("what, why, what instead", the
  same format the expert uses, `docs/spec.md:265`). Up to 5 flags. The line-select UI already exists for line
  questions (`Exercise.tsx:197-216`).
- **After reveal:** in the annotated copy (`AnnotatedCode`), each learner flag renders as a "You" thread
  beside the reviewer's thread. A summary line reads: "Primary finding: found (L25). Also matched: L20. Not
  flagged by the reviewer: L12. You missed: L3-4 (design)."
- **Matching:** a flag matches a comment whose range, widened by one line, contains it. The **primary** comment
  is the first `bug`/`security`/`perf` comment on a bug snippet (already required, `authoring.md:77`), any
  `smell` comment on a smell snippet, and none on a clean snippet. Add an optional `primary` marker in
  `## Review` for cases the rule gets wrong. Unmatched flags are shown, not scored: an expert's 3 to 8 comments
  are not exhaustive.
- **Why:** this is the actual task, production of review comments, followed by comparison with an expert
  model. Self-explanation and comparison against a worked example are both well-supported learning
  mechanisms.

### 3. Reorder: call, then questions, then reveal. Impact H, effort S

- Questions unlock only after "your call" is locked (Cut #9). The bottom bar becomes `Your call →
  Questions (n) → Reveal`, and snippets without questions skip the middle step.
- Record `foundUnaided` (the call is right and the primary was flagged before the questions opened) and
  `foundWithHelp`.

### 4. Concept mastery with spaced re-tests on a *different* snippet. Impact H, effort M

- **Concept** = the primary smell or bug class. These are already canonical in front matter. In the plan,
  37 smells and 48 bug classes appear 3 or more times as a primary (`plan/slots.yaml`), so re-test supply
  exists. Add `concept` to the index entry as a spoiler field (read only after reveal, like `kind`).
- **Clean snippets need a link.** Clean primaries are free-form today (`plan/slots.yaml:6016`,
  `[ignore-flag-in-effect-cleanup]`; 224 distinct). Add `resembles: <bug class or smell>` for traps and
  "after-state" cleans (`docs/spec.md:135`). React-mid-006 would become `resembles: race-condition`. Each
  concept then has positive and negative cases (contrasting cases). **Decide this before the main wave**: it is
  one front-matter line per slot now, and an 800-file migration later (`docs/spec.md:660`).
- **Schedule** (a Leitner variant by exercise count, since practice is irregular): a miss (wrong call, or
  primary not found) puts the concept in box 0, due after 3 more exercises. Each unaided find moves it up a
  box, with gaps of 8, 20 and 50 exercises. `pickNext` (`library.ts:82-85`) serves a due concept about 1 time in
  3 and the seeded shuffle the rest. For a due concept it picks an unread snippet in a **different language and
  domain** where one exists (varied practice aids transfer), and alternates the problem form with a clean
  `resembles` case so that "a repeat means a bug" is never a safe bet.
- Nothing about the concept is shown before reveal. After reveal, a line says "Second time you've met Flag
  Argument; last time you missed it."

### 5. Replace "accuracy by topic" with a signal-detection and calibration view. Impact H, effort S (after #1-2)

- Today, Home shows question accuracy across 8 topics, computed from questions only
  (`library.ts:128-143`). That measures the questions rather than the skill, it is empty for 40% of the
  library, and "refactoring" pools 27+ smells.
- **Replace it with:**
  - **Hit rate per kind:** of real bugs, how many you called bug; the same for smells.
  - **False-alarm rate:** of clean snippets, how many you called bug or smell. Show it separately for traps.
  - **Calibration:** accuracy at Guess, Leaning and Sure.
  - **Concept table:** seen, found unaided, found with help, missed.
- **"Sure and wrong" list:** every high-confidence miss is linked for re-reading. High-confidence errors are
  the ones most improved by feedback (the hypercorrection effect), so they are the best re-read list.
- No points or totals to chase; every number is a rate with its denominator shown.

### 6. Staged reveal: compare first, then the expert, then the article. Impact M, effort S

- Reveal opens on a **Compare** block: your call vs the actual kind, your flags vs the threads, and question
  results. Next comes the annotated review. The write-up opens with "What to notice".
- This structure already mostly exists in the Review/Write-up tabs (`Reveal.tsx:403-415`). The change is
  ordering and the Compare block. It gives feedback on the learner's own attempt before new material arrives.

### 7. Rapid triage drill. Impact M-H, effort S (after #1)

- **What:** a "Triage 10" session over unread **short** snippets. For each, read, make the call, then flag one
  line. The mini-reveal shows the headline, the primary comment and "What to notice" only; the full exercise
  stays one tap away.
- **Why:** many quick, varied exposures with immediate category feedback train discrimination (perceptual
  learning), and trap snippets get many more repetitions.
- **Cost to weigh:** each snippet is then spoiled for the full exercise. With 800 snippets, and 192 short
  junior/mid ones (`plan/slots.yaml`), this is acceptable if triage stays an opt-in mode.
- No timer: speed is not the target skill early on, and time pressure rewards guessing.

### 8. Concept glossary, linked from reveal. Impact M, effort M

- One entry per canonical smell and bug class (about 85 that recur): a 2-sentence definition, the usual
  clue, the usual cure (a refactoring name), and links to **revealed** snippets of it, plus `resembles`
  cleans. Spoiler-safe: an entry lists only revealed examples. It is reached from the concept on the verdict
  card.
- This gives the concepts schema-level names that hold across languages, which aids transfer. Flashcards are
  not recommended (see Dropped).

### 9. Resurface your own note when the concept returns. Impact M, effort S

- After reveal on a snippet whose concept you have seen before, show "Your note from `py-mid-017`: …". Notes
  already exist (`Reveal.tsx:322-390`). The note is a cue the learner wrote, retrieved at a spaced interval.

### 10. Write-the-fix, for smell and bug snippets, desktop only. Impact M, effort M

- **What:** after the call and before reveal, an optional "Draft the fix" editor (a plain textarea seeded
  with the original). At reveal, a three-way toggle shows Yours / Expert / Diff (yours vs expert), using the
  build-time `diff` package at runtime or a small LCS.
- No execution and no grading; self-comparison only. It is lower than the items above because typing code on
  a 390 px phone is poor UX (`docs/spec.md:12`), and the flag comment (#2) captures most of the generative
  benefit.

### Dropped, with reasons

- **Timed "spot it" drills:** time pressure adds load without targeting the skill, and encourages guessing.
  Triage (#7) keeps the volume without the clock.
- **Flashcards of smell names:** naming a smell is not recognizing it in code. The code-fragment version
  of a flashcard is the triage drill.
- **Predict-the-output as a mode:** trace MCQs already do this (`ts-mid-001.md:226`). Keep it as a
  question-writing guideline.
- **Explain-to-a-junior:** this is self-explanation, but it is self-graded free text that duplicates the flag
  comment.
- **Cross-language transfer as a mode:** this becomes a property of the scheduler (#4), not a screen.
- **PR-diff review:** this is high realism (real review is of diffs), but it needs a new content format
  (base + patch) across an 800-slot plan that is already written. Revisit as a v2 content track.
- **Prerequisite graphs and adaptive track promotion:** the per-concept table (#5) lets the learner choose.
  At most, add a suggestion line ("unaided find rate at mid over the last 20 is 75%; try senior").

## Where I disagree with the spec

- **"Optionally answer"** (`docs/spec.md:7`, `:15`, `:18`). Optional answering lets a learner never produce
  anything and still see progress. One required tap is not a burden, and it is what makes everything else
  measurable. The escape hatch stays, but it is recorded.
- **Line questions: "Any line in the accepted range"** (`docs/spec.md:37`). This is gameable by design. All
  picks should be required to land in the range (Cut #2).
- **Short answers self-graded right or wrong** (`docs/spec.md:40`). Binary self-grading of multi-part answers
  over-credits. Use idea-unit checklists (Cut #3).
- **"Next exercise" picks an unread snippet** (`docs/spec.md:42`; `library.ts:83`). A concept that was missed
  then never comes back except by chance. The interleaved random pick is right; the absence of a re-test is
  not (Add #4).
- **"Progress (keep it light)… accuracy per topic"** (`docs/spec.md:46-47`). Light is right, but this is
  light in the wrong place. Topic accuracy over questions omits false alarms on clean code, which is the
  failure the traps exist to train out (`docs/spec.md:135`). Store one call per snippet and report hit,
  false-alarm and calibration rates (Add #5).
- **Ban on streaks: agree, for a different reason.** A streak rewards showing up, and with an ungated Reveal
  it can be kept alive with zero effort. Even with the gate, it pushes toward easy, short picks on busy days.
  Habit can be supported without a streak by spacing (due concepts on Home), with nothing to lose.
- **Ban on points: agree.** Points reward volume and easy filters. Rates with denominators (Add #5) give
  feedback without a score to farm. Calibration is the one number that improves only by being honest.
- **Ban on AI grading: agree for anything authoritative; disagree as a blanket rule.** The spec's own
  standard (`docs/spec.md:8`, "a wrong explanation… costs more than a missing feature") argues against an LLM
  deciding correctness. The weakest feedback in the redesigned loop, though, is on the learner's free-text
  review comments (Add #2), where the only comparison is self-comparison. When hosted as a claude.ai
  artifact, an optional "second opinion on my comments" is defensible. It would be labeled as such, never
  stored as correctness, and offline-safe by being absent elsewhere. Low priority; not in the top 10.
- **Write-up word floors** (`docs/spec.md:270`). Floors produce padding (A2 proves it) and give seniors
  *more* text, which is the wrong way round under expertise reversal. Keep the ceilings only (Cut #4).
- **Clean traps must ask "Is there a bug here?"** (`docs/spec.md:263`) and **bug snippets need a bug-locating
  line question** (`:262`). Both are subsumed by the universal call and flags. Drop them and spend the
  question budget on tracing (Cut #8).
- **"Show kind before reading"** (`docs/spec.md:24`). Fine as a first-exposure option, but it should stop
  counting toward detection stats (Cut #10).

## Top 10, ranked

1. Require a verdict + confidence tap before reveal, with a recorded skip (H/S).
2. Flag lines with optional one-line comments before reveal, shown as "You" threads beside the expert's,
   with auto-matching to the primary comment (H/M).
3. Reorder to call, then questions, then reveal, and record found-unaided vs found-with-help (H/S).
4. Concept mastery with spaced re-tests on a different snippet, language and domain, plus a `resembles`
   field on clean slots, decided before the main wave (H/M).
5. Replace topic accuracy with hit rate, false-alarm rate on cleans/traps, calibration and a "sure and
   wrong" list (H/S).
6. Line questions: every pick must land in range (M/S).
7. Short answers: idea-unit checklist instead of "I had it / I missed it" (M/S + content rule).
8. Cut write-up word floors, add a say-it-once rule and an explanation ceiling, drop the write-up Verdict
   subsection and the tags row (M/S, content rules before the main wave).
9. Staged reveal: Compare first, then the review, then the write-up starting at "What to notice" (M/S).
10. Opt-in "Triage 10" drill on short snippets, untimed (M-H/S after #1).
