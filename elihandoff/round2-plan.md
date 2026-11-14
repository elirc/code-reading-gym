# Code Reading Gym: round 2 plan (2026-11-13)

Orchestrator plan for the request *"review entire app and improve, use fable to orchestrate and several opus
agents to review and implement, add more content, new features, more upskill and reinforcing key things in each
section"*.

Read with `elihandoff/HANDOFF.md` (state, hazards) and `review/council/improve-synthesis.md` (round-1 spec).
Nothing here is implemented yet. Nothing is committed.

**Start condition for every workstream: round 1 has finished.** That means: app unit tests green, script tests
green, all 12 snippets verified, `npm run content` has published 12 snippets to `public/data`, and the e2e/visual
pass has stopped editing `e2e/` and `src/styles/app.css`. Until then the round-1 engineers own `scripts/`, the 12
snippets, their `verify/` folders, `e2e/` and `src/styles/app.css`.

Basis of the review: the source as it stands in the working tree, the 12 snippets, `plan/slots.yaml`, and the
screenshots in `elihandoff/shots/`. The screenshots use fixture data, so they show layout and copy, not the real
library. Nothing was run except `npm run plan:check` (passes).

---

## 1. Review findings

Severity: **A** blocks learning, **B** weakens it, **C** polish.

### 1.1 Exercise: reading

| # | Sev | Finding | Evidence |
|---|---|---|---|
| R1 | B | Nothing teaches *how* to read. The learner gets code and three buttons. A junior has no method, and the app never names the reading move that would have found the issue. Level descriptions exist only once, in the placement card. | `src/screens/Exercise.tsx:542-583`, `src/components/HomeSections.tsx:28`, `shots/phone-light-ex-reading.png` |
| R2 | B | On a phone the bar shows three buttons of similar weight: "Your call", "Questions (3)", "Reveal review". Questions answered first mark the call as `helped`, but nothing tells the learner that calling first is the cold read. | `Exercise.tsx:297-300, 462-478`, `shots/phone-light-ex-reading.png` |
| R3 | C | Stale comments describe behaviour that no longer exists ("show kind before reading", "A multi-select draft does not [count]"). The second one contradicts A10. Answers autosave, so the branch is dead, but it will mislead the next editor. | `Exercise.tsx:8`, `Exercise.tsx:360-362` |
| R4 | C | The diff of a PR exercise is folded inside the context block, and the summary line is a long sentence. On a phone the PR card pushes the code below the fold. | `src/components/PrPanel.tsx:16-19`, `shots/phone-light-pr-reading.png` |

### 1.2 Exercise: your call and your review

| # | Sev | Finding | Evidence |
|---|---|---|---|
| Y1 | B | A new comment defaults to the label **Bug**. The fixture shows a learner calling "Smell" and labelling the comment "Bug". The default biases the label the learner would otherwise have to choose. | `src/components/YourReview.tsx:171`, `shots/phone-light-yr-with-call.png` |
| Y2 | B | Confidence is optional and visually secondary, yet calibration and the "sure and wrong" list depend on it. A call without confidence silently drops out of both. | `YourReview.tsx:98-107`, `src/lib/learning.ts:92-96` |
| Y3 | C | On a phone the call sheet shows the "Make your call first" message plus three tall radio cards. The third option ("Looks fine") is below the fold, the one that matters most for false-alarm training. | `shots/phone-light-yr-need-call.png` |

### 1.3 Exercise: reveal and compare

| # | Sev | Finding | Evidence |
|---|---|---|---|
| C1 | **A** | **Compare asks "Did it say the same thing?" without showing either comment.** Each finding shows a severity pill, a line range and three buttons. The expert's text and the learner's text are further down, in the annotated copy. The self-check is the main source of the "findings caught" rate and the re-test queue, and it is made blind. | `src/components/Compare.tsx:78-99`, `shots/phone-light-compare.png`, `shots/desktop-light-compare-marked.png` |
| C2 | B | Matching by line slack gives false "next to it" hints. One learner comment on line 1 is reported as next to the finding on line 1 *and* the finding on lines 2–4. | `src/lib/review.ts:9-20`, `shots/desktop-light-compare-marked.png` (Design, Lines 2–4) |
| C3 | B | The note field sits directly under the verdict, above the comparison. It asks "What will you look for next time?" before the learner has seen what they missed. | `src/components/Reveal.tsx:196-197`, `shots/phone-light-reveal-top.png` |
| C4 | B | The verdict card lists up to three smells and four refactorings as links, with no single sentence to keep. The takeaways sit at the end of the Write-up tab, which a phone learner may never open. | `Reveal.tsx:35-72`, `shots/phone-light-reveal-top.png`, `src/components/Writeup.tsx:136-172` |
| C5 | B | Every finding weighs the same in the self-check. A snippet with one bug and four nits asks for five marks before the Second opinion unlocks, and nits dilute the "findings caught" rate (19% in the fixture). | `Compare.tsx:103`, `learning.ts:100-105`, `shots/phone-light-home-progress.png` |
| C6 | C | The "Not quite." branch is unreachable: a wrong call on a clean snippet is always a false alarm, which is handled one branch earlier. Dead text. | `Compare.tsx:52-58` |

### 1.4 Exercise: write-up and what next

| # | Sev | Finding | Evidence |
|---|---|---|---|
| W1 | B | "What next" offers navigation only. There is no recap, no statement of what comes back and when, and no reflection. A missed concept is mentioned only if this exercise *was* a re-test. | `Exercise.tsx:73-162`, `shots/phone-light-what-next.png` |
| W2 | B | "Revisit missed questions (1)" changes the learner's Browse status filter as a side effect and leaves it changed. | `Exercise.tsx:89-92` |
| W3 | C | "Next exercise" appears twice on a phone at the end of the review: in the What next block and in the fixed bar. | `shots/phone-light-what-next.png` |
| W4 | C | "More like this" chips print raw concept keys (`off-by-one`, lower-cased smell names) instead of glossary names. | `Exercise.tsx:135-139` |

### 1.5 Home

| # | Sev | Finding | Evidence |
|---|---|---|---|
| H1 | B | The phone Home is about 4,250 px tall with a progressed record: next card, continue, workout, review again, a six-row table, calibration, two meter groups and a second table. The action is at the top, but everything below is undifferentiated reporting. | `shots/phone-light-home-progress.png`, `src/screens/Home.tsx:64-190` |
| H2 | B | The skill table states rates without direction. "False alarms on clean code: 1 of 1, 100%" sits in the same column and style as rates where 100% is good. Rates over one or two exercises are shown as percentages. | `HomeSections.tsx:162-198`, `shots/phone-light-home-progress.png` |
| H3 | **A** | **"Review again" promises a re-test the library cannot deliver.** `pickNextWithReason` skips a due concept when no unrevealed snippet carries it. With 12 snippets only one concept (`async-ordering`) has a second carrier. A due concept then stays "due now" on Home for ever. | `src/lib/library.ts:111-117`, `HomeSections.tsx:122-145`, concept list in §4.1 |
| H4 | B | Progress is counted in reveals ("3 of 3", bars to 100%). A learner who skipped and revealed everything sees full bars. Nothing shows mastery per concept or per path. `path` is in the index and is used nowhere in `src/`. | `Home.tsx:26-41, 139-160`, `src/types.ts:44` |
| H5 | C | The placement card explains the tracks in one dense sentence, then never again. | `HomeSections.tsx:28`, `shots/phone-light-home-first-run.png` |

### 1.6 Browse and shared sets

| # | Sev | Finding | Evidence |
|---|---|---|---|
| B1 | B | The "Missed" status means "missed a question". A wrong call, or a missed main finding, on a snippet without questions (4 of 12 have none) is not findable. | `src/lib/library.ts:17-24`, `src/lib/questions.ts` (`hasMissedQuestion`) |
| B2 | C | Revealed rows show the headline but not the learner's own outcome (called right or wrong). The list cannot be scanned for "what did I get wrong". | `src/screens/Browse.tsx` rows, `shots/phone-light-browse.png` |
| B3 | C | No way to browse by skill path, though the plan gives 570 of 800 slots a path. | `Browse.tsx:154-163` |

### 1.7 Glossary

| # | Sev | Finding | Evidence |
|---|---|---|---|
| G1 | **A** | **The phone glossary page is about 100,000 px tall.** All 173 entries render fully expanded. `#/glossary/<term>` scrolls into the middle of it. | `shots/phone-light-glossary-term.png` (780 × 100,786), `src/screens/Glossary.tsx:70-109` |
| G2 | B | Definitions contain Markdown backticks and are rendered as plain text, so the learner sees literal `` `any` `` and `` `except:` ``. | `Glossary.tsx:77-80`, `shots/phone-light-glossary.png` |
| G3 | B | The glossary is a reference list with no link to the learner's record. It does not show which concepts were met, missed or are due, and it offers nothing to do. | `Glossary.tsx` |
| G4 | C | `GlossaryLink` uses a `title` attribute for the definition, which does nothing on touch. | `src/components/GlossaryLink.tsx:9` |

### 1.8 Workout

| # | Sev | Finding | Evidence |
|---|---|---|---|
| K1 | B | The summary lists rows and a hit count. It does not restate what each exercise taught, and it ends with "New workout" buttons. The session has no consolidation step. | `src/screens/Workout.tsx:41-80`, `shots/phone-light-workout-summary.png` |
| K2 | B | Triage is a length filter and nothing else. The synthesis asked for "call plus one flag, then a mini reveal"; the learner gets the full reveal. | `src/lib/prefs.ts:147-149`, `HomeSections.tsx:106-116` |
| K3 | C | "about 25 min" is wall-clock time between start and finish, including breaks. The summary cannot restart a Triage workout. | `Workout.tsx:29`, `Workout.tsx:82-95` |

### 1.9 Settings

| # | Sev | Finding | Evidence |
|---|---|---|---|
| S1 | C | Settings is sound. Interview mode is the only learning control and is explained in one line. No finding blocks learning. | `src/screens/Settings.tsx:156-175` |

### 1.10 Content (12 snippets)

| # | Sev | Finding | Evidence |
|---|---|---|---|
| T1 | **A** | **Re-tests have almost no material.** Concepts with exactly one carrier: off-by-one, open-redirect, catching-too-broadly, keyboard-inaccessible, boolean-operator-mistake, library-contract-misuse, Flag Argument, Repeated Switches, Insider Trading. All 10 `variant_of` siblings of existing snippets are `wave: later`. | front matter of `content/**`, `plan/slots.yaml` |
| T2 | B | Format predicts kind. Both diff snippets are bugs (`ts-mid-073`, `react-junior-050`); the one multi-file snippet is a smell (`react-mid-074`). A learner can call a PR exercise "Bug" without reading. | same |
| T3 | B | Kind mix is 7 bug, 2 smell, 3 clean. No clean showcase exists; the clean snippets are one trap and two nits. Two smells cannot train "smell or fine". | same |
| T4 | B | Cells with no snippet: TypeScript senior, React senior and Node mid. Senior has 2 of 12. | same |
| T5 | B | 4 of 12 snippets have no questions (`py-senior-032`, `react-mid-074`, `ts-junior-004`, `ts-mid-073`), and three of them are the only carrier of their concept. For those, the only learning signal is the call. | `grep -c '^### Q'` per file |
| T6 | C | The writing is strong. The first takeaway of each snippet already reads as a one-sentence rule (for example `py-junior-033`: "A difference between two dates counts from 0…"). The app does not use it. | `content/python/junior/py-junior-033.md` Takeaways, `content/react/mid/react-mid-006.md` Takeaways |

### 1.11 What works and stays

The pre-reveal call, the "You" threads on the annotated copy (`shots/phone-light-annotated-you-thread.png`),
"Start here", the option rationales, key-point ticks, proof section, spoiler discipline in every list, and the
merge model. Round 2 builds on these and does not restructure them.

---

## 2. "Upskill and reinforce" design

### 2.1 Three shared building blocks

Everything in this section rests on three small pieces of data. None needs a learner-visible AI and none adds
points or streaks.

**(a) Key idea.** One sentence per snippet: the thing to remember. It is the first bullet of `### Takeaways`,
extracted at compile time into `keyIdea` (inline HTML) on both `Snippet` and `SnippetMeta`. It is a spoiler
field, read only after reveal. No snippet file changes, so no re-verification (see §4.2).

**(b) Reading checks.** A fixed catalog of ten reading moves, in `src/lib/checks.ts`. Each glossary entry for a
smell or bug class names the one check that finds it. Each level has a short checklist drawn from the catalog.

| id | Check, as the learner sees it |
|---|---|
| `edges` | Walk the first, the last and the empty case through every loop, slice and index. |
| `trace` | Pick one concrete input and follow it to the return value. |
| `contract` | For each library call, ask what it really takes and returns. |
| `failure` | For each call that can fail, find where the failure goes. |
| `order` | Where two things are in flight, ask what happens if they finish the other way round. |
| `trust` | For each value from outside, find where it is checked before it is used. |
| `state` | For each piece of state, find its one owner and every writer. |
| `names` | Compare what each name promises with what the code does. |
| `change` | Imagine the next likely change and count the places it touches. |
| `approve` | Before objecting, find the line that already handles your worry. |

Level checklists: junior = `trace`, `edges`, `names`, `approve`; mid adds `contract`, `failure`, `order`;
senior adds `trust`, `state`, `change`.

**(c) Concept states.** `src/lib/learning.ts` already computes a Leitner box for *missed* concepts. Round 2 adds
one function that returns a state for *every* concept the learner has met:
`new` (never met) → `met` (seen once, caught) → `review` (missed; in the re-test schedule) → `solid` (caught on
at least two different snippets with no later miss, or cleared the schedule). Derived from existing progress
fields. Nothing new is stored.

### 2.2 Per section

| Section | Skills it should build | What the learner sees and does | Data |
|---|---|---|---|
| **Home** | Knowing what to practise; honest self-picture. | Top: Next exercise. Then one **"Due for review"** card with at most three items, each with an action that works today: a sibling exercise when one exists, else a **second pass** (§3, F4). Then **"Your reviewing"** as three plain sentences picked from the rates (strongest, weakest, calibration) with the table folded under "All numbers". Rates need at least 3 calls before a percentage shows; below that, counts only. False alarms are worded as a count to bring down. Then **"Concepts"**: `N solid · N in review · N met` linking to the glossary, and **paths** as rows of "caught / met" built from revealed snippets only. Reveal meters fold under "Library coverage". | `computeSkills`, new `conceptStates`, new `pathProgress`, `retestQueue`. |
| **Browse** | Finding weak spots again. | Status filter "Missed" also matches a wrong call or a missed main finding. Revealed rows carry a small outcome mark (Got it / Missed) next to "Revealed". A **Path** filter appears in practice mode only, because a path name hints at the topic. | `outcome()`, `meta.path`. |
| **Exercise: read** | A repeatable reading method. | A folded **"How to read this"** line above the code toolbar. It opens the level's checklist (4, 7 or 10 lines). It is open by default for the learner's first three exercises at that level, then folded (worked-example fading). The checks are generic per level, never per snippet, so they are no spoiler. Nothing is ticked or stored. | `checksForLevel(level)`, count of revealed snippets at the level. |
| **Exercise: call** | Committing; calibration. | Confidence becomes part of the call: after choosing Bug / Smell / Looks fine, the three confidence segments are highlighted as the next step and Reveal says "Reveal review" only once one is picked; a text link "Reveal without saying how sure" stays. A new comment has **no default label**; the learner picks one. On a phone the three call options are a compact segmented row with the hint shown for the selected one, so "Looks fine" is never below the fold. | Existing `CallRecord`. |
| **Exercise: questions** | Tracing and locating. | Unchanged, except one line above the first question when no call exists: "Answering first counts your call as made with help." | Existing. |
| **Exercise: reveal** | Seeing the gap between own and expert reading. | Order becomes: verdict card → **"One thing to remember"** (key idea) → **"The check that finds this"** (one check line, from the primary concept) → Compare → question results → annotated copy → **reflection** → What next. The verdict card keeps the kind, headline and the primary concept; other smells and refactorings fold under "More names". | `keyIdea`, `checkFor(concept)`. |
| **Exercise: compare** | Honest self-assessment. | Each finding shows the **expert's comment text**, and under it the learner's matched comment text, or "You left no comment near these lines". A learner comment is offered to the nearest finding only (one match per comment). The **main finding is asked first and alone**; the rest fold under "Other findings (N)" and are optional. Marks on `nit` and `question` findings do not count in the "findings caught" rate. | `review[]`, `flags`, `primary`. |
| **Exercise: reflection** | Turning a miss into a rule. | The note field moves below the review. Its prompt depends on the outcome: right → "What made you sure?"; false alarm → "What made correct code look wrong?"; missed → "What would you check next time to catch this?"; sure and wrong → "You were sure. What misled you?". The saved note is shown again when the same concept comes back after its reveal ("Your note from last time"). | `outcome()`, `note`, `conceptsOf`. |
| **Exercise: what next** | Knowing what returns. | One line states the schedule: "*Off-by-one* comes back in about 2 exercises" or "…as a second pass, since no other exercise carries it yet". "Revisit missed" links to Browse without changing saved filters (a session-only filter). Chips show glossary names. | `retestQueue`, `RETEST_INTERVALS`. |
| **Glossary → "Concepts"** | A vocabulary tied to cues, not names. | Entries are collapsed rows: name, state mark, and the "Look for" cue. Opening one shows the definition (inline code rendered), its reading check, related terms, "Seen in" (revealed only), and the learner's key ideas from those snippets. A filter "Mine" lists only concepts met. Page height on a phone drops from ~100,000 px to a list. | `GLOSSARY`, `conceptStates`, `keyIdea` from the index. |
| **Workout** | Interleaved practice with a consolidation step. | **Before:** if a concept is in review, one warm-up line on the first exercise: "Last time you missed *X*. Look for: <cue>." Shown only when the workout's first exercise does **not** carry X, so it never spoils. **After:** the summary lists each exercise's key idea under its row, then asks "Which one will you use this week?" The picked idea is stored as that snippet's note prefix only if the note is empty. Triage becomes real: after the call, a short reveal (verdict, key idea, main finding) with "Full review" as a link. | `keyIdea`, `conceptStates`, `prefs.workout`. |
| **Settings** | none | No learning change. One new switch: "Show reading checks before each exercise" (auto / always / never). | `prefs.checks`. |
| **Content** | Transfer across languages. | Each concept gets a second carrier, clean snippets that resemble a bug, and formats that do not predict kind (§4). The first takeaway is written as the key idea. | Authoring rule, §4.2. |

### 2.3 Rejected, with reasons

- **Tickable checklists stored per exercise.** It turns reading into box-ticking and adds a progress field for
  no measurable signal.
- **Smell-name flashcards and a glossary quiz.** Naming is not spotting (ruled in round 1). The second pass
  (F4) is retrieval on real code instead.
- **Daily goals, streaks, mastery percentages, badges, level-up screens.** Against the established principles.
  Concept states are words, not scores.
- **A per-snippet checklist or `check:` field in the snippet file.** Editing a snippet file invalidates its
  verification. The concept-to-check map in the glossary gives the same result for free.
- **Timers in workouts.** Ruled out in round 1; Triage stays untimed.
- **AI-written feedback or recaps.** The key idea is authored and proven content.
- **A separate "Stats" screen.** Home already holds the numbers; the fix is to say less, not to add a page.
- **Hints before reveal that depend on the snippet** (path name, concept warm-up on a carrier). Spoilers.

---

## 3. New features, ranked by learning value per unit of effort

| Rank | Feature | Value | Effort | Design |
|---|---|---|---|---|
| F1 | **Compare shows both comments; main finding first** | High | S | §2.2 "compare". Fixes C1, C2, C5. `Compare.tsx` renders `c.html` and matched flag text; `matchFlags` assigns each flag to its nearest finding. `computeSkills` ignores marks on `nit` and `question`. |
| F2 | **One thing to remember** | High | S | `keyIdea` from the first takeaway (pipeline, §4.2). Shown under the verdict, in the workout summary, in the glossary entry, and on a second pass. |
| F3 | **Reflection after the review, outcome-aware; note resurfaces** | High | S | §2.2 "reflection". Moves `NoteField`, varies its label, and adds a "Your note from last time" line on the reveal of a later snippet that shares a concept. |
| F4 | **Second pass** | High | M | A cold re-read of an already revealed snippet, at `#/again/<id>`. The code is shown without annotations. The learner (1) taps the line or lines of the main finding, or taps "Nothing to flag" for a clean snippet, then (2) sees the key idea, the expert's main comment and whether their lines touched its range (±1). A hit moves the concept up a box exactly as a sibling exercise would. Offered from "Due for review" when no unrevealed sibling exists, and for "sure and wrong" snippets after 5 further exercises. Stored as `recall: { hit: boolean; at: string; n: number }` on the snippet's progress (merge: higher `n` wins, then newer `at`). This is what makes spaced repetition work with a small library (fixes H3). |
| F5 | **Reading checks** | Med-High | M | §2.1 (b) and §2.2 "read" and "reveal". `src/lib/checks.ts`, a `check` field on glossary entries, a folded panel before reveal, one line after reveal, and on Home "Checks you miss most" once 3 misses share a check. |
| F6 | **Concepts view with states** | Med | M | §2.2 "Glossary". Collapsed rows, inline code rendering, state marks, "Mine" filter. Fixes G1 to G4. |
| F7 | **Home says three things** | Med | S-M | §2.2 "Home". Fixes H1, H2, H4. |
| F8 | **Workout warm-up and recap; real Triage** | Med | M | §2.2 "Workout". Fixes K1 to K3. Time shown is the sum of capped per-exercise gaps (cap 15 min), not wall clock. |
| F9 | **Call ergonomics** | Med | S | No default label, confidence as the second step, compact phone call row. Fixes Y1 to Y3. |
| F10 | **Outcome in Browse; "Missed" covers calls; Path filter in practice mode** | Low-Med | S | Fixes B1 to B3. |
| F11 | **What next states the schedule** | Low-Med | S | Fixes W1 to W4. |

Not this round: write-the-fix, discussion mode for sets, export of concept states, a path-ordered curriculum
screen. Each needs more content than the library has.

---

## 4. More content

### 4.1 Twelve new snippets, all `wave: core`

Library goes from 12 to 24. Chosen so that every concept already in the library gains a second carrier, format
stops predicting kind, the smell and clean counts rise, and the empty senior cells get a first snippet. Short
and medium slots only, no multi-file, to keep verification affordable.

| Order | Slot | Kind | Concept | Len | Q | Why this slot |
|---|---|---|---|---|---|---|
| 1 | `ts-junior-075` | bug | off-by-one | short | yes | Second carrier for off-by-one, in another language than `py-junior-033`. |
| 2 | `py-mid-002` | clean / trap | ceiling-division idiom | short | yes | Clean contrast for off-by-one: `resembles: [off-by-one]`. |
| 3 | `ts-senior-042` | bug | open-redirect | short | yes | Second carrier for `node-senior-008`; first TypeScript senior snippet. |
| 4 | `node-junior-035` | smell | Flag Argument | short | yes | Second carrier for `py-mid-017`; third smell; Node JS (ESM). |
| 5 | `ts-mid-030` | bug | async-ordering | medium | yes | Third carrier, a view-model instead of a route or an effect. |
| 6 | `node-mid-018` | clean / trap | Promise.all keeps input order | short | yes | `resembles: [async-ordering]`; first Node mid snippet. |
| 7 | `py-junior-017` | clean / trap | narrow except, chained context | medium | yes | `resembles: [catching-too-broadly]`, the contrast for `py-senior-032`. |
| 8 | `node-junior-075` | bug | library-contract-misuse | short | no | Second carrier for `ts-mid-073`, and a non-diff one. |
| 9 | `py-junior-007` | clean / nits, **diff** | keyword-only paging | short | no | A PR that should be approved: ends "diff means bug". |
| 10 | `react-junior-027` | bug | stale-closure | short | yes | New core React concept; first React bug in file format. |
| 11 | `react-senior-045` | bug | stale-closure | short | yes | Its second carrier; first React senior snippet. |
| 12 | `react-mid-032` | smell | Repeated Switches | medium | yes | Second carrier for `py-mid-017`'s other smell; fourth smell. |

After the round: 13 bug, 4 smell, 7 clean; Python 7, TypeScript 6, React 6, Node 5; senior 4; every existing
concept except keyboard-inaccessible, boolean-operator-mistake and Insider Trading has two carriers (their core
siblings are long or multi-file; next round). The order column is the priority: **if verification runs long,
stop after 8** and the pairs for off-by-one, open-redirect, Flag Argument, async-ordering, catching-too-broadly
and library-contract-misuse are still complete.

Each clean trap carries `resembles` and `false_alarm`. Each new snippet's first takeaway is its key idea.

### 4.2 Schema additions and migration

The constraint that shapes this: a snippet's verify result is keyed by a hash of the snippet file, its harness
folder and the runner sources (`scripts/lib/harness.ts:261-331`: `verify.ts`, `extract.ts`, `lib/harness.ts`,
`lib/load.ts`, `lib/parse.ts`, `lib/proc.ts`, `lib/tokenize.ts`, `lib/catalog.ts`, `lib/paths.ts`). **Editing
any existing snippet file, or any of those nine sources, forces all 12 (then 24) snippets to be re-verified.**
`scripts/compile.ts` and `scripts/validate.ts` are not in the hash.

| Addition | Where | Migration of the 12 existing snippets |
|---|---|---|
| `keyIdea` (inline HTML) on `Snippet` and `SnippetMeta` | `scripts/compile.ts` takes the first `<li>` of the Takeaways section. `src/types.ts` gets `keyIdea?: string` on both. | **None.** Derived at compile. All 12 already have 2 to 5 takeaways. A re-compile publishes it. |
| Authoring rule: the first takeaway is the key idea | `docs/authoring.md`; `scripts/validate.ts` warns (not errors) when the first takeaway is over 30 words or starts with a pronoun that needs the code to make sense. | None. Existing first takeaways were checked by reading: all stand alone. The warning is advisory. |
| `check` on glossary entries | `src/lib/glossary.ts` (app data, not content). | None. |
| `recall` on `SnippetProgress` | `src/progress/types.ts`, `validate.ts`, `merge.ts`, `state.ts`. | Old progress has no `recall`; absence means "no second pass yet". |

No new front-matter field this round. No change to `parse.ts`, `catalog.ts` or any other hashed source.

### 4.3 Sizing

Round-1 experience: one snippet takes one agent roughly 30 to 60 minutes to write and 5 to 15 minutes of
machine time to verify at `--jobs 1`, with retries when vitest workers fail to start. All heavy commands queue
on one lock. Twelve snippets across two writers is 2 to 3 hours of verify time interleaved with the app
workstreams' test runs. That fits one round; more would not. The stop-after-8 rule is the safety valve.

---

## 5. Workstreams

Five Opus implementers, started together once round 1 has finished. File ownership is exclusive.

| WS | Owner | Goal | Depends on |
|---|---|---|---|
| A | Opus A, "loop" | Exercise loop: reading checks panel, call ergonomics, reveal order, Compare, reflection, What next | C's `src/lib/checks.ts` and `keyIdea` type (first 30 minutes of C); B's `conceptSchedule` helper (contract below) |
| B | Opus B, "practice" | Learning model, second pass, Home, Workout, Browse, progress `recall` | C's `checks.ts`, `keyIdea` |
| C | Opus C, "concepts and pipeline" | `keyIdea` in the pipeline, checks catalog, glossary as Concepts | none; does its two contract files first |
| D | Opus D, "content TS and Node" | 6 snippets | round 1 published |
| E | Opus E, "content Python and React" | 6 snippets | round 1 published |

### Shared contracts (fixed here so A, B and C can work in parallel)

```ts
// src/types.ts (owned by C). Added to SnippetMeta and so to Snippet:
keyIdea?: string;            // sanitized inline HTML; SPOILER: read only after reveal

// src/lib/checks.ts (owned by C)
export type CheckId = 'edges' | 'trace' | 'contract' | 'failure' | 'order' | 'trust' | 'state' | 'names' | 'change' | 'approve';
export interface Check { id: CheckId; title: string; text: string }   // title 1-3 words, text = the sentence in §2.1
export const CHECKS: Record<CheckId, Check>;
export function checksForLevel(level: Level): Check[];
/** The check that finds a concept (a smell name, bug class or `resembles` key, any casing). undefined when unmapped. */
export function checkFor(concept: string): Check | undefined;

// src/lib/learning.ts (owned by B)
export type ConceptLevel = 'met' | 'review' | 'solid';
export interface ConceptStatus { concept: string; level: ConceptLevel; due: boolean; exercisesUntilDue: number; seenOn: SnippetMeta[]; missedOn?: SnippetMeta }
export function conceptStates(index: SnippetMeta[], progress: ProgressMap): ConceptStatus[];
export function primaryConcept(m: SnippetMeta): string | undefined;   // bugClass, else smells[0], else resembles[0]
```

Rules for all three app streams:

- **CSS:** do not edit `src/styles/app.css` or `tokens.css`. Put new rules in your own file
  (`src/styles/r2-loop.css`, `r2-practice.css`, `r2-concepts.css`) and import it from one of your own
  components. Use existing tokens only. Vitest runs with `css: false`, so this does not affect unit tests.
- **`src/App.test.tsx` belongs to A.** B and C write new test files next to their code. If a B or C change
  breaks an `App.test.tsx` assertion, list it in the final report; do not edit that file.
- If a contract file from another stream is not there yet, wait a few minutes and re-check, or code against the
  signature above and mock it in tests. Never create another stream's file.

### Machine rules (identical in every brief)

```
MACHINE RULES (shared, saturated Windows box; read elihandoff/HANDOFF.md §2)
- Every heavy command (vitest, verify, tsc, playwright, build, npm run content) goes through the lock:
    bash elihandoff/tools/heavy.sh <your-label> <command...>
  Run it in the foreground with a long timeout. One heavy command at a time.
- vitest: always --maxWorkers=1 and one file at a time, e.g.
    bash elihandoff/tools/heavy.sh A npx vitest run --config vitest.config.ts --maxWorkers=1 src/App.test.tsx
- "Timeout waiting for worker to respond" / "Failed to start" is the machine, not your test. Retry (up to 6
  times, pause 20 s). Do not patch node_modules or raise the vitest config.
- Light commands need no lock: npm run validate -- --only <id>, npm run plan:check, npm run lines -- <id>, git diff.
- Never commit, never stash, never git checkout/restore files. The whole tree is uncommitted work.
- Never kill processes you did not start. Other projects' node processes run on this machine.
- Do not write Python/TS inside bash heredocs; write a file with the Write tool and run it.
- Stay inside the files your brief lists. If you must touch another file, stop and say so in your report.
```

---

### WS-A: exercise loop

**Owns:** `src/screens/Exercise.tsx`, `src/components/{YourReview,Compare,Reveal,Questions,AnnotatedCode,Writeup,PrPanel,SecondOpinion}.tsx`,
`src/lib/review.ts`, new `src/components/{ReadingChecks,Recap}.tsx`, new `src/styles/r2-loop.css`,
`src/App.test.tsx`, new `src/lib/review.test.ts`.
**Must not touch:** `src/lib/learning.ts`, `library.ts`, `prefs.ts`, `src/progress/*`, Home, Browse, Workout,
Glossary, `src/types.ts`, `app.css`, `scripts/`, `content/`, `e2e/`.

**Acceptance**
- Compare shows the expert comment HTML and the learner's matched comment text for every finding; each learner
  comment matches at most one finding (the nearest; ties go to the heavier severity).
- The main finding is asked first; other findings are inside a `<details>` "Other findings (N)".
- Reveal order: verdict → One thing to remember → The check that finds this → Compare → question results →
  annotated copy → reflection (note) → What next. Both new blocks are absent when their data is absent.
- Reflection label varies by outcome (four cases in §2.2).
- New comment has no default label; Save is disabled until a label and a line are chosen.
- Phone (390 px): the three call options and the confidence row are visible without scrolling the sheet.
- "How to read this" renders before reveal from `checksForLevel`; open by default while the learner has fewer
  than 3 revealed snippets at that level; honours `prefs.checks` if B has added it (read defensively:
  `(prefs as { checks?: string }).checks ?? 'auto'`).
- No spoiler before reveal: a test asserts that with an unrevealed record the DOM contains none of headline,
  key idea, kind label or check-that-finds-this text.
- `npx tsc -p tsconfig.app.json --noEmit` clean; `src/App.test.tsx` and `src/lib/review.test.ts` pass.

**Brief (send as is)**

```
You are implementing workstream A ("exercise loop") of round 2 for Code Reading Gym, a React + Vite app at
C:\Users\Owner\Desktop\codereview where engineers practise reading code. Read first, in this order:
elihandoff/round2-plan.md (sections 1.1-1.4, 2, 3 and "Shared contracts" in 5), elihandoff/HANDOFF.md,
docs/amendments.md A10, then src/screens/Exercise.tsx and src/components/{YourReview,Compare,Reveal,Questions}.tsx.
Look at elihandoff/shots/phone-light-{ex-reading,yr-need-call,yr-with-call,reveal-top,compare,what-next}.png
with the Read tool to see the current UI.

YOU OWN (edit only these): src/screens/Exercise.tsx; src/components/YourReview.tsx, Compare.tsx, Reveal.tsx,
Questions.tsx, AnnotatedCode.tsx, Writeup.tsx, PrPanel.tsx, SecondOpinion.tsx; src/lib/review.ts;
new src/components/ReadingChecks.tsx and Recap.tsx; new src/styles/r2-loop.css (import it from Reveal.tsx);
src/App.test.tsx; new src/lib/review.test.ts.
DO NOT EDIT: src/styles/app.css, src/types.ts, src/lib/learning.ts, library.ts, prefs.ts, checks.ts,
glossary*.ts, src/progress/*, any other screen, scripts/, content/, verify/, e2e/, docs/.
Other agents are working in those files right now.

CONTRACTS YOU CONSUME (written by other agents; signatures are in round2-plan.md section 5):
- src/lib/checks.ts: CHECKS, checksForLevel(level), checkFor(concept). If the file is missing, wait and
  re-check; in tests, vi.mock it.
- Snippet.keyIdea?: string (inline HTML, spoiler). Absent in old data: render nothing.
- src/lib/learning.ts: primaryConcept(meta), conceptStates(index, progress). Until they exist, fall back to
  meta.bugClass ?? meta.smells?.[0] ?? meta.resembles?.[0] and to the existing retestQueue.

BUILD
1. Compare (plan F1, findings C1, C2, C5, C6): show each finding's expert comment (Html of c.html) and the
   learner's matched comment text. Change matchFlags in src/lib/review.ts so each learner comment is assigned
   to one finding only: the nearest by line distance within MATCH_SLACK, ties to the heavier severity. Ask the
   main finding first; put the others in <details> "Other findings (N)". SecondOpinion becomes ready once the
   main finding is marked. Remove the unreachable "Not quite." branch.
2. Reveal order (C3, C4): verdict card (kind, headline, primary concept as a GlossaryLink; other smells and
   refactorings inside <details> "More names") -> Recap "One thing to remember" (snippet.keyIdea) -> "The check
   that finds this" (checkFor(primary concept)) -> Compare -> QuestionResults -> AnnotatedCode -> NoteField ->
   after. NoteField label by outcome: right "What made you sure?"; false alarm "What made correct code look
   wrong?"; missed call or missed main finding "What would you check next time to catch this?"; sure and wrong
   "You were sure. What misled you?". Keep the debounce/flush behaviour exactly.
3. Your review (Y1-Y3, R2): no default label on a new comment (FlagDraft.severity may be '' until chosen;
   Save disabled until label and line are set). After a call is picked, present confidence as the next step;
   the primary button reads "Reveal review" once a confidence is set, and a quiet link "Reveal without saying
   how sure" reveals without one. Under 768 px render the three call options as one compact row with the hint
   of the selected option below. When the Questions panel opens with no call, show one line: "Answering first
   counts your call as made with help."
4. ReadingChecks (R1): a <details> above the code toolbar, summary "How to read this", listing
   checksForLevel(meta.level). Open by default while fewer than 3 snippets of that level are revealed. Never
   snippet-specific. Read prefs.checks defensively ('auto' | 'always' | 'never'; default 'auto').
5. What next (W1-W4): one sentence on when the primary concept returns, from conceptStates (or retestQueue);
   chips show glossary names (findEntry(name)?.name ?? name); "Revisit missed questions" navigates to Browse
   without calling setFilters (leave a TODO comment naming workstream B's session filter if it is not there);
   on a phone do not render the in-block Next button when the fixed bar already shows it.
6. Fix the stale comments at Exercise.tsx line 8 and lines 360-362.

PRINCIPLES THAT MUST HOLD: nothing that reveals kind, concept, headline, key idea or review text is in the DOM
before reveal; no points, streaks or scores; no AI grading; every control at least 44 px tall on a phone; the
layout works at 390 px wide; all new interactive elements are keyboard reachable with visible focus.

TESTS: update src/App.test.tsx for the new order and labels (helpers revealNow(user) and setFromList(true)
already exist there). Add tests for: both comment texts in Compare; one-match-per-comment; main finding first;
the four reflection prompts; no default label; the spoiler assertion before reveal; ReadingChecks open/folded.
Add src/lib/review.test.ts for matchFlags.

DONE WHEN: bash elihandoff/tools/heavy.sh A npx tsc -p tsconfig.app.json --noEmit is clean, and
src/App.test.tsx and src/lib/review.test.ts pass with --maxWorkers=1.

<paste the MACHINE RULES block from round2-plan.md section 5 here>

FINAL REPORT (under 300 words): what you built, test counts, anything you could not finish, every place you
needed another workstream's file, and any assertion in App.test.tsx you had to delete rather than update.
```

---

### WS-B: practice model, second pass, Home, Workout, Browse

**Owns:** `src/lib/{learning,library,prefs,session,router,labels,questions}.ts` and their tests,
`src/progress/*`, `src/App.tsx`, `src/screens/{Home,Workout,Browse,SetView,Settings}.tsx`,
`src/components/HomeSections.tsx`, new `src/screens/SecondPass.tsx`, new `src/styles/r2-practice.css`,
new test files `src/screens/{Home,Workout,SecondPass}.test.tsx`.
**Must not touch:** WS-A's and WS-C's files, `src/App.test.tsx`, `app.css`, `scripts/`, `content/`, `e2e/`.

**Acceptance**
- `conceptStates` and `primaryConcept` exist with the contract signatures and are unit tested (met, review,
  solid, due, `exercisesUntilDue`).
- `computeSkills` leaves `nit` and `question` marks out of `findings`; unit tested. (It needs each finding's
  severity: add `findingSeverities?: Severity[]` to the index only if C agrees in the contract; otherwise count
  the main finding alone via `meta.primary`. **Default: count the main finding alone.**)
- `recall` field: sanitized, merged (higher `n`, then newer `at`), dropped on unrevealed records, reset by
  epoch; covered in `src/progress/*.test.ts`.
- `#/again/<id>` works only for a revealed snippet; otherwise it redirects to `#/s/<id>`. A hit or miss feeds
  `retestQueue` exactly like a sibling exercise.
- Home on a 390 px phone with the fixture record of `shots/phone-light-home-progress.png` is under 2,400 px
  tall with folds closed; "Due for review" never lists an item without a working action.
- No percentage is shown for a rate with fewer than 3 samples.
- Browse "Missed" matches a wrong call or a missed main finding; Path filter renders only in practice mode.
- Triage reveal is short (verdict, key idea, main finding, "Full review" link).
- `tsc` clean; `src/lib/learning.test.ts`, `src/lib/library.test.ts`, `src/progress/progress.test.ts`,
  `src/progress/recheck.test.ts` and the three new screen tests pass.

**Brief (send as is)**

```
You are implementing workstream B ("practice") of round 2 for Code Reading Gym, a React + Vite app at
C:\Users\Owner\Desktop\codereview where engineers practise reading code. Read first: elihandoff/round2-plan.md
(sections 1.5, 1.6, 1.8, 2, 3 and "Shared contracts" in 5), elihandoff/HANDOFF.md (sections 2 and 6),
docs/amendments.md A6 and A10, then src/lib/learning.ts, src/lib/library.ts, src/lib/prefs.ts,
src/progress/{types,merge,validate,state}.ts, src/screens/{Home,Workout,Browse}.tsx,
src/components/HomeSections.tsx. Look at elihandoff/shots/phone-light-{home-progress,home-first-run,
workout-summary,browse}.png with the Read tool.

YOU OWN (edit only these): src/lib/learning.ts, library.ts, prefs.ts, session.ts, router.ts, labels.ts,
questions.ts and their *.test.ts; everything in src/progress/; src/App.tsx; src/screens/Home.tsx, Workout.tsx,
Browse.tsx, SetView.tsx, Settings.tsx; src/components/HomeSections.tsx; new src/screens/SecondPass.tsx; new
src/styles/r2-practice.css (import it from HomeSections.tsx); new tests src/screens/Home.test.tsx,
Workout.test.tsx, SecondPass.test.tsx.
DO NOT EDIT: src/App.test.tsx, src/screens/Exercise.tsx, src/screens/Glossary.tsx, any other component,
src/types.ts, src/lib/checks.ts, src/lib/glossary*.ts, src/styles/app.css, scripts/, content/, verify/, e2e/,
docs/. Other agents are working in those files right now. You may READ and reuse components such as CodeView.

CONTRACTS: you PROVIDE, in src/lib/learning.ts, exactly the signatures in round2-plan.md section 5
(ConceptLevel, ConceptStatus, conceptStates, primaryConcept). Write these first: workstreams A and C import
them. You CONSUME SnippetMeta.keyIdea?: string (inline HTML, spoiler; may be absent) and src/lib/checks.ts
(checkFor, CHECKS); if checks.ts is missing, wait and re-check, and vi.mock it in tests.

BUILD
1. learning.ts: conceptStates over every concept met on revealed snippets. 'review' = in retestQueue;
   'solid' = caught on at least 2 different snippets with no later miss, or cleared the schedule; else 'met'.
   exercisesUntilDue from RETEST_INTERVALS. pathProgress(index, progress): per path, {met, caught} over
   revealed snippets only. In computeSkills, count findings from the main finding only (meta.primary).
   Treat a second pass (progress.recall) as one more history event for that snippet's concepts.
2. Progress: add recall?: { hit: boolean; at: string; n: number } to SnippetProgress. validate.ts sanitizes it
   and drops it on unrevealed records; merge.ts keeps the higher n, then the newer at; a higher epoch still
   replaces the whole record. state.ts: recordRecall(id, hit). Keep every existing merge rule intact.
3. Second pass: route { name: 'again'; id } at #/again/<id>, hrefFor.again(id), wired in App.tsx. Screen
   SecondPass.tsx: load the snippet; if it is not revealed, navigate to the exercise. Show title, context and
   CodeView with line selection (no annotations). Ask: "Where is the main finding? Tap the line or lines, or
   choose Nothing to flag." On submit: hit = for bug/smell, a picked line within 1 line of the primary review
   comment's range and no more than 5 lines picked; for clean, "Nothing to flag". Then show: result in words,
   snippet.keyIdea, the expert's main comment, and links "Open the full review" and "Next exercise".
   recordRecall(id, hit).
4. Home (plan section 2.2 "Home"; findings H1-H5): order = placement (first run) -> Next exercise -> Continue
   -> Due for review (max 3; each item is a sibling exercise when pickNextWithReason can find one for that
   concept, else a second pass link; never an item without an action; never name the concept on a link that
   opens an UNREVEALED snippet: say "A re-test is ready" instead) -> Workout -> Your reviewing (three plain
   sentences: strongest rate, weakest rate, calibration; full table inside <details> "All numbers"; no
   percentage under 3 samples; false alarms worded as "N of M clean snippets flagged") -> Concepts line
   (N solid, N in review, N met; links to #/glossary) and path rows from pathProgress -> <details> "Library
   coverage" holding the existing meters and the topic table. Offer "sure and wrong" snippets as second passes
   once 5 further exercises have been revealed.
5. Workout (K1-K3): summary rows show keyIdea under the headline; a closing question "Which one will you use
   this week?" with one radio per row; the pick is saved as that snippet's note only when its note is empty.
   Time = sum of gaps between consecutive reveals, each capped at 15 minutes. Add "New triage of 10".
   Triage: add prefs.workout.triage handling only in YOUR files: expose effectiveReveal(prefs): 'short' |
   'full' from prefs.ts so workstream A can adopt it later; do not edit Exercise.tsx. Warm-up: export
   workoutWarmup(index, progress, nextId) from learning.ts returning {concept, lookFor} only when the next
   exercise does not carry that concept; render it on Home's "Continue workout"/start card.
6. Browse (B1-B3): status "Missed" also matches outcome() === 'miss'; revealed rows show "Got it" or "Missed"
   beside "Revealed"; a Path filter group (labels in labels.ts) inside the practice-mode block only. Add a
   session-only status filter in session.ts (setSessionStatus) so a link can open Browse on "Missed" without
   changing saved prefs.
7. Settings: one Segmented "Reading checks before each exercise": Auto / Always / Never -> prefs.checks.
   sanitizePrefs must accept old prefs without it.

PRINCIPLES THAT MUST HOLD: no kind, topic, concept, path, headline or key idea of an UNREVEALED snippet is
ever rendered or put in a link label; no points, streaks, badges or scores; no AI grading; phone-first at
390 px with 44 px touch targets; progress merging stays monotone and convergent (read the header comments of
src/progress/merge.ts before changing it).

DONE WHEN: bash elihandoff/tools/heavy.sh B npx tsc -p tsconfig.app.json --noEmit is clean, and each of
src/lib/learning.test.ts, src/lib/library.test.ts, src/progress/progress.test.ts,
src/progress/recheck.test.ts, src/screens/Home.test.tsx, Workout.test.tsx, SecondPass.test.tsx passes when
run alone with --maxWorkers=1.

<paste the MACHINE RULES block from round2-plan.md section 5 here>

FINAL REPORT (under 300 words): what you built, test counts per file, anything unfinished, every visible text
or role on Home/Browse/Workout/Settings that you renamed or removed (workstream A owns src/App.test.tsx and
the overseer must fix assertions there), and what workstream A still has to wire (triage short reveal).
```

---

### WS-C: concepts and pipeline

**Owns:** `src/types.ts`, new `src/lib/checks.ts` (+ test), `src/lib/glossary.ts`, `src/lib/glossaryIndex.ts`,
`src/screens/Glossary.tsx`, `src/components/GlossaryLink.tsx`, new `src/styles/r2-concepts.css`,
new `src/screens/Glossary.test.tsx`; and in the pipeline **only** `scripts/compile.ts`, `scripts/validate.ts`,
`scripts/__tests__/compile.test.ts`, `scripts/__tests__/validate.test.ts`, `docs/authoring.md`,
`docs/amendments.md` (append A11), `src/test/fixtures.ts`.
**Must not touch:** the nine hashed runner sources listed in §4.2, any snippet, `verify/`, `plan/`, `e2e/`,
`app.css`, WS-A's and WS-B's files.

**Acceptance**
- Within the first 30 minutes: `src/types.ts` has `keyIdea?` on `SnippetMeta`; `src/lib/checks.ts` exports the
  contract. `tsc` clean at that point.
- `compile.ts` emits `keyIdea` on index entries and snippet files from the first Takeaways bullet; a compile
  test covers it. `validate.ts` warns (never errors) on a first takeaway over 30 words.
- `git diff --stat` shows no change to `scripts/verify.ts`, `scripts/extract.ts`, `scripts/lib/{harness,load,parse,proc,tokenize,catalog,paths}.ts`.
- Every smell and bug-class glossary entry has a `check`; a test asserts full coverage and that every `check`
  is a valid `CheckId`.
- Glossary on a 390 px phone renders collapsed rows; with all rows closed the page holds no definition text;
  inline code in definitions renders as `<code>`; `#/glossary/<term>` opens and focuses that entry.
- `tsc -p tsconfig.app.json` and `tsc -p tsconfig.scripts.json` clean; `src/lib/checks.test.ts`,
  `src/screens/Glossary.test.tsx`, `scripts/__tests__/compile.test.ts`, `scripts/__tests__/validate.test.ts` pass.

**Brief (send as is)**

```
You are implementing workstream C ("concepts and pipeline") of round 2 for Code Reading Gym, a React + Vite
app at C:\Users\Owner\Desktop\codereview where engineers practise reading code. Read first:
elihandoff/round2-plan.md (sections 1.7, 2.1, 2.2 "Glossary", 4.2 and "Shared contracts" in 5),
elihandoff/HANDOFF.md, docs/authoring.md, then src/types.ts, src/lib/glossary.ts (first 80 lines and a
sample), src/lib/glossaryIndex.ts, src/screens/Glossary.tsx, scripts/compile.ts. Look at
elihandoff/shots/phone-light-glossary.png with the Read tool. (phone-light-glossary-term.png is 100,000 px
tall: that is the bug.)

YOU OWN (edit only these): src/types.ts; new src/lib/checks.ts and checks.test.ts; src/lib/glossary.ts,
glossaryIndex.ts; src/screens/Glossary.tsx; src/components/GlossaryLink.tsx; new src/styles/r2-concepts.css
(import it from Glossary.tsx); new src/screens/Glossary.test.tsx; src/test/fixtures.ts; scripts/compile.ts;
scripts/validate.ts; scripts/__tests__/compile.test.ts and validate.test.ts; docs/authoring.md;
docs/amendments.md (append a section A11 only).
NEVER EDIT these, because any change to them invalidates every snippet's recorded verification, which takes
hours to redo: scripts/verify.ts, scripts/extract.ts, scripts/vitest.verify.config.ts, scripts/lib/harness.ts,
load.ts, parse.ts, proc.ts, tokenize.ts, catalog.ts, paths.ts, anything under content/ or verify/.
ALSO DO NOT EDIT: src/App.test.tsx, src/styles/app.css, src/lib/learning.ts, src/screens/Exercise.tsx or any
file not listed above. Other agents are working there right now.

DO THESE TWO FIRST (other workstreams import them), then run tsc:
1. src/types.ts: add to SnippetMeta
     /** SPOILER. The one thing to remember: the first takeaway, as sanitized inline HTML. */
     keyIdea?: string;
2. src/lib/checks.ts with exactly the exports in round2-plan.md section 5 "Shared contracts", the ten checks
   and sentences of section 2.1(b), checksForLevel (junior: trace, edges, names, approve; mid adds contract,
   failure, order; senior adds trust, state, change), and checkFor(concept) that looks the concept up in the
   glossary (findEntry) and returns CHECKS[entry.check].

THEN
3. Pipeline: in scripts/compile.ts derive keyIdea from the first list item of the "Takeaways" write-up
   section (reuse the inline Markdown renderer and sanitizer the file already uses for points/why), and emit
   it on the index entry and the snippet JSON. In scripts/validate.ts add a WARNING (not an error) with rule
   id writeup/key-idea when the first takeaway has more than 30 words. Add tests to
   scripts/__tests__/compile.test.ts and validate.test.ts. Add keyIdea to the fixtures in
   src/test/fixtures.ts. Document in docs/authoring.md under Takeaways: "The first bullet is the key idea:
   one sentence, at most 30 words, that makes sense without the code. The app shows it on its own after
   reveal." Append A11 to docs/amendments.md describing round 2's rules: key idea, reading checks, concept
   states, second pass, main-finding-only self-check (take the wording from round2-plan.md sections 2 and 3).
4. Glossary data: add check: CheckId to every entry of kind 'smell' and 'bug-class' in src/lib/glossary.ts
   (refactorings get none). Choose the reading move that actually finds it: off-by-one -> edges;
   async-ordering, stale-closure -> order; open-redirect, ssrf, injection classes -> trust;
   library-contract-misuse -> contract; catching-too-broadly and error-handling classes -> failure; Flag
   Argument, Mysterious Name, naming smells -> names; Insider Trading, Shotgun Surgery, Repeated Switches,
   Divergent Change -> change; shared mutable state smells -> state; logic errors with no better fit -> trace.
   'approve' is for what clean snippets resemble and is applied by the app, not stored on entries.
5. Glossary screen ("Concepts"; findings G1-G4): each entry is a collapsed row (a <details> or a button with
   aria-expanded) showing the name, a state word and the "Look for" cue. Opening it shows the definition, "How
   to find it" (the check sentence), related terms, "Seen in" (revealed snippets only, as now) and, for each
   of those snippets, its keyIdea. Render backticked spans in definition and lookFor as <code> (write a small
   safe renderer that splits on backticks; never dangerouslySetInnerHTML with these strings). State words
   come from conceptStates(index, progress) in src/lib/learning.ts (workstream B; signature in the plan; if it
   is not there yet, guard the import behind a local adapter that returns [] and note it in your report):
   "In review", "Solid", "Met", or nothing. Add a "Mine" option to the existing segmented filter: concepts
   with a state. #/glossary/<term> opens that entry, scrolls to it and focuses it. Keep the page heading text
   "Glossary" and the nav label unchanged (tests elsewhere rely on them); add the subtitle "Concepts and what
   to look for".
6. GlossaryLink: drop the title attribute; keep it a plain link.

PRINCIPLES THAT MUST HOLD: the glossary names no unrevealed snippet; no points, streaks or mastery
percentages (states are words); no AI; phone-first at 390 px with 44 px touch targets; keyboard reachable.

DONE WHEN, each run alone through the lock with --maxWorkers=1:
  bash elihandoff/tools/heavy.sh C npx tsc -p tsconfig.app.json --noEmit
  bash elihandoff/tools/heavy.sh C npx tsc -p tsconfig.scripts.json --noEmit
  bash elihandoff/tools/heavy.sh C npx vitest run --config vitest.config.ts --maxWorkers=1 src/lib/checks.test.ts
  ... src/screens/Glossary.test.tsx
  bash elihandoff/tools/heavy.sh C npx vitest run --config scripts/vitest.scripts.config.ts --maxWorkers=1 scripts/__tests__/compile.test.ts
  ... scripts/__tests__/validate.test.ts
and `git diff --stat -- scripts/verify.ts scripts/extract.ts scripts/lib/harness.ts scripts/lib/load.ts
scripts/lib/parse.ts scripts/lib/proc.ts scripts/lib/tokenize.ts scripts/lib/catalog.ts scripts/lib/paths.ts`
shows no change made by you. Do NOT run npm run compile, npm run content or npm run verify: the overseer
publishes.

<paste the MACHINE RULES block from round2-plan.md section 5 here>

FINAL REPORT (under 300 words): what you built, test counts, the number of glossary entries per check, any
entry you were unsure how to map, and anything unfinished.
```

---

### WS-D and WS-E: content

**WS-D owns:** `content/typescript/**` and `content/node/**` files for `ts-junior-075`, `ts-mid-030`,
`ts-senior-042`, `node-junior-035`, `node-junior-075`, `node-mid-018`, and `verify/typescript/<id>/`,
`verify/node/<id>/` for those ids.
**WS-E owns:** `py-mid-002`, `py-junior-017`, `py-junior-007`, `react-junior-027`, `react-senior-045`,
`react-mid-032`, and their `verify/python/<id>/`, `verify/react/<id>/` folders.
**Neither touches:** existing snippets or harnesses, `scripts/`, `plan/`, `src/`, `verify/_lib`,
`verify/python/{crg.py,conftest.py}`, `e2e/`.

**Acceptance (each snippet)**
- `npm run validate -- --only <id>` reports 0 errors; warnings are read and either fixed or explained in NOTES.md.
- `npx tsx scripts/verify.ts --only <id> --jobs 1 --timeout 900` passes through the official runner, with the
  original failing as required for bugs and the sabotage run failing.
- Matches its slot in `plan/slots.yaml` (kind, topic, domain, length bucket, questions, format, path, clean_style).
- First takeaway is the key idea (one sentence, at most 30 words, stands alone).
- Clean traps carry `resembles` and `false_alarm`. Every option has a `why:`. Short answers have `point:` lines.
- Final check by each writer: `npm run validate` (whole library) shows 0 errors.

**Brief (send as is; replace the id list and label for D or E)**

```
You are a content writer for round 2 of Code Reading Gym (repo C:\Users\Owner\Desktop\codereview), an app
where engineers practise reading code. Each exercise is one Markdown snippet plus a test harness that proves
its claims. You write SIX new snippets, in this priority order, finishing and verifying each before starting
the next:

  [WS-D]  ts-junior-075, ts-senior-042, node-junior-035, ts-mid-030, node-mid-018, node-junior-075
  [WS-E]  py-mid-002, py-junior-017, py-junior-007, react-junior-027, react-senior-045, react-mid-032

Read first: docs/authoring.md (the contract: every rule in it is enforced), docs/amendments.md A7, A8 and
A10 "Content format", elihandoff/HANDOFF.md section 2, and elihandoff/round2-plan.md section 4. Then find
each of your ids in plan/slots.yaml: the slot is the specification (kind, topic, primary, domain, length,
questions, format, path, clean_style, brief). Never edit plan/slots.yaml; if a brief is unworkable, say so in
that harness's NOTES.md and in your report.

Study these finished snippets and their harnesses as models before writing:
  bug, with ordered questions: content/python/junior/py-junior-033.md + verify/python/py-junior-033/
  clean trap:                  content/react/mid/react-mid-006.md    + verify/react/react-mid-006/
  smell:                       content/python/mid/py-mid-017.md      + verify/python/py-mid-017/
  Node JS (ESM) bug:           content/node/junior/node-junior-027.md + verify/node/node-junior-027/
  diff format:                 content/typescript/mid/ts-mid-073.md  + verify/typescript/ts-mid-073/
  clean, approve with nits:    content/python/mid/py-mid-025.md      + verify/python/py-mid-025/

YOU CREATE ONLY: content/<lang>/<level>/<id>.md and verify/<lang>/<id>/ for your six ids.
DO NOT EDIT anything else: not the existing snippets or harnesses, not scripts/, plan/, src/, verify/_lib,
verify/python/crg.py or conftest.py, docs/, e2e/. Another writer is adding snippets in the other languages
at the same time, and three app engineers are working in src/.

WHAT ROUND 2 NEEDS FROM EACH SNIPPET (on top of docs/authoring.md)
- The FIRST bullet under "### Takeaways" is the key idea: one sentence of at most 30 words that states a
  rule a reviewer can reuse and that makes sense without seeing this code. The app shows it alone after
  reveal and in re-tests. Write it first; if you cannot, the snippet has no clear point yet.
- These snippets exist to be the SECOND example of a concept the library already has (see the "Why this
  slot" column in round2-plan.md section 4.1). Read the existing carrier of your concept and make yours
  differ in surface: another domain, another shape of code, the defect in another kind of place. A learner
  who memorised the first must still have to read the second.
- Clean traps: set clean_style: trap, resembles: [<the bug class or smell it looks like>], and false_alarm
  (the blocking comment a reviewer is tempted to leave, and why it is wrong). py-mid-002 resembles
  off-by-one; node-mid-018 resembles async-ordering; py-junior-017 resembles catching-too-broadly.
- py-junior-007 is format: diff, clean with nits only: a pull request that should be approved. Give it a
  pr_description. Its review has no bug or security comment.
- Set notice_first. Give every mcq/multi option a why: line. Give every short question 2 to 4 point: lines.
  Use questions_in_order: true when a later question would give an earlier answer away.
- No doc comment that states the invariant the bug breaks. Title and context must not hint at the kind.
- The code must be a realistic module a strong reviewer needs more than ten seconds on.

WORKFLOW PER SNIPPET
1. Write the code in a scratch file outside the repo tree's tracked folders (your scratchpad), format it
   (prettier --single-quote --print-width 100, or .venv/Scripts/python -m ruff format --line-length 100),
   and only then paste it into the Markdown.
2. npm run lines -- <id>      (get line numbers before writing review comments and line answers)
3. npm run validate -- --only <id>      (light; repeat until 0 errors; read every warning)
4. bash elihandoff/tools/heavy.sh <D or E> npx tsx scripts/verify.ts --only <id> --jobs 1 --timeout 900
   Never write NOTES.md or any other file into the harness folder while verify is running: the run is then
   marked failed. If the failure is "Timeout waiting for worker to respond", it is the machine: run it again.
   TypeScript harnesses are type-checked as one project with everyone's harnesses, so a type error may come
   from the other writer's unfinished folder: check the path in the error before changing your code.
5. Re-run step 3 after any edit, and step 4 after any edit to the snippet or its harness (the result is
   keyed to their exact content).
When all six are done: npm run validate (whole library) must show 0 errors.
Do NOT run npm run content, npm run compile or an unfiltered npm run verify: the overseer publishes.

IF TIME RUNS SHORT: a verified snippet is worth more than two unverified ones. Stop after the fourth rather
than leave any snippet unverified, and delete nothing: report which ids are verified, which are written but
unverified, and which are not started.

<paste the MACHINE RULES block from round2-plan.md section 5 here>

FINAL REPORT (under 300 words): a table of id, validate result, verify result (with the "failed as required"
line for bugs), and the key idea sentence of each; any warning you left in place and why; any slot brief you
had to deviate from.
```

---

## 6. Integration and oversight plan

The overseer (Fable) does this after all five report. One heavy command at a time, through `heavy.sh`.

1. **Collect and scope-check.** Read the five reports. `git status --short` and `git diff --stat`: confirm
   each stream stayed in its files, that none of the nine hashed runner sources changed
   (`git diff --stat -- scripts/verify.ts scripts/extract.ts scripts/lib/`), and that no existing snippet or
   harness changed (`git diff --stat -- content verify` against the round-1 end state).
2. **Type-check everything:** `npx tsc -p tsconfig.app.json --noEmit`, then `tsconfig.scripts.json`.
3. **Cross-cutting code review** of the diff, by reading:
   - *Spoiler safety:* grep every new use of `keyIdea`, `headline`, `kind`, `path`, `conceptsOf`,
     `primaryConcept`, `checkFor` in `src/` and confirm each sits behind `status === 'revealed'` or inside the
     reveal panel. Check link labels on Home's "Due for review" in particular.
   - *Contracts:* A's fallbacks for `primaryConcept` / `conceptStates` / `prefs.checks` replaced by the real
     imports; C's glossary adapter replaced by B's `conceptStates`; A's Triage reveal wired to B's
     `effectiveReveal`.
   - *Progress:* `recall` in `merge.ts` is commutative and idempotent; reset epoch still wins.
   - *Principles:* no score, streak or percentage-as-mastery crept in; no `window.confirm`; 44 px targets.
   - *CSS:* the three `r2-*.css` files use tokens only; no rule overrides an `app.css` selector by accident.
4. **Fix `src/App.test.tsx`** for the renames B and C reported. Then run every app test file alone:
   `src/App.test.tsx`, `src/lib/*.test.ts`, `src/progress/*.test.ts`, `src/screens/*.test.tsx`,
   `src/styles/contrast.test.ts`. Then `npm run test:scripts` file by file.
5. **Content review** of the 12 new snippets by reading each one: does the code need more than ten seconds;
   is the key idea a rule; does the second carrier differ in surface from the first; no tells. Then
   `npm run validate`, `npm run plan:check`, `npm run dedupe`, `npm run coverage` (non-strict).
6. **Publish:** `npm run content` (validate → verify → dedupe → compile). Verify should be served from cache
   for all 24. If any existing snippet re-runs, stop and find which hashed file changed. Inspect
   `public/data/index.json` (24 entries, each with `keyIdea`) and two snippet files, one diff and one clean trap.
7. **e2e:** update `e2e/helpers.ts` and the specs for the new reveal order, the confidence step and the
   glossary rows (round 1 no longer owns `e2e/`). Run
   `CRG_APP_BUILD_ONLY=1 npx playwright test e2e/smoke.spec.ts e2e/regressions.spec.ts e2e/real.spec.ts`.
   Add one spec each for: second pass hit and miss; "Due for review" with and without a sibling; glossary
   deep link on a phone.
8. **Screenshots:** extend `elihandoff/tools/shots-browser.mjs` to cover reading-checks open and folded, the
   new call sheet, the new reveal top, Compare with both comments, reflection, What next, second pass (ask and
   result), Home (first run, progressed, folds open), Concepts (list, open entry, "Mine"), workout summary
   with recap, Triage short reveal. Phone 390 and desktop 1280, light and dark. Read every phone-light shot
   and a sample of the rest. Check: Home under 2,400 px; glossary no longer tens of thousands of px; nothing
   clipped at 390 px. Run `e2e/screenshots.spec.ts` on purpose, last, and review the tracked PNGs.
9. **Fold the CSS:** once round 1 has released `app.css`, leave the three `r2-*.css` files as they are (they
   are imported by components); only move rules if a selector conflict was found in step 3.
10. **Update `elihandoff/HANDOFF.md`:** new date; §1 adds "Round 2" with what was delivered; §3 table re-filled
    with actual results from steps 2 to 8; §5 becomes a table of all 24 snippets with verify status; §6 gains
    "Round 2 map" (checks, concept states, second pass, key idea, the three CSS files, new routes, new progress
    field); §7 lists what was cut (snippets 9 to 12 if the stop rule fired, features not finished) and the next
    content targets (carriers for keyboard-inaccessible, boolean-operator-mistake, Insider Trading; a clean
    showcase; a second multi-file). Add a "Status" section to `review/council/improve-synthesis.md` marking
    what A8, A10 and A11 delivered.
11. **Report to the user** with the screenshot paths, test counts, the snippet count, and anything not done.
    **Do not commit** unless the user asks; suggested commits then are (a) round-1 groups from HANDOFF §4.7,
    (b) round-2 app, (c) round-2 pipeline and docs, (d) round-2 content.

### Risks to watch

| Risk | Guard |
|---|---|
| A pipeline edit touches a hashed source and forces 24 re-verifies | WS-C brief names the files; step 1 checks the diff; step 6 stops on the first unexpected re-run. |
| Two writers' TypeScript harnesses break each other's `tsc` | Brief tells them to read the path in the error; the lock serialises runs; integration verifies all 24 together. |
| A, B and C drift from the contracts | Signatures are fixed in §5; step 3 replaces every fallback. |
| `App.test.tsx` churn | Single owner (A); B and C report renames; overseer reconciles in step 4. |
| Key idea or path leaks before reveal | Dedicated spoiler tests in A and B; grep review in step 3; e2e spoiler check in step 7. |
| Round 1 is not actually finished when round 2 starts | Start condition at the top; overseer confirms `public/data/index.json` has 12 entries and the lock is free before sending any brief. |
