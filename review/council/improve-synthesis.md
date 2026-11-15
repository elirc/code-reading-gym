# Improvement council: synthesis

Five Opus reviewers, each told to argue against the spec where it deserves it:

| Lens | Report |
|---|---|
| Learning science and teaching method | `improve-learning.md` |
| Line-by-line content adversary (4 gold snippets) | `improve-content.md` |
| Curriculum and library plan (800 slots) | `improve-curriculum.md` |
| Hands-on product and features (built app, 390 and 1280 px) | `improve-product.md` |
| Learner personas and competitive landscape | `improve-personas.md` |

The orchestrator checked these claims against the code before writing this summary:

- Line answers count as correct if any one of up to 5 picks is in range (`src/lib/questions.ts:43`).
- `pickNext` skips every snippet that has any progress record (`src/lib/library.ts:83`), and every load writes one (`src/screens/Exercise.tsx:97`).
- Topic labels assume a kind (`src/lib/labels.ts:15-16`), so a clean snippet's verdict reads "Clean · Logic bugs".
- `ts-mid-001` still carries `bug_class: short-circuit-mistake` (`:12`).
- Two Q3 prompts reveal the Q2 answer line (`ts-mid-001.md:69`, `node-senior-008.md:126`).
- The plan splits 480 slots with questions and 320 without. A naive grep finds 44 accessibility hits, but every one is the substring "variable", so the real count of React accessibility slots is 0, as the curriculum review says. SSRF has 0 slots.

## Verdict

The content is the strongest part of the project. Every finding is proven by a test, there are clean "trap" snippets, and the "What to notice" reading paths are good. None of the four gold snippets needs replacing. The weakness is the loop around the content: **the learner never commits to anything before reveal**. Questions are optional and 40% of slots have none. Reveal is the primary button from the first second. Progress counts reveals. So the app can't tell whether the learner found the issue, can't see a false alarm on a clean trap, and has nothing to bring back later. Four of the five reviewers reached this conclusion on their own. Most other improvements depend on the record that a pre-reveal commitment creates.

The second theme is timing. Only 4 of 800 snippets exist. Any schema or plan change made before the main generation wave costs almost nothing; the same change after it costs 800 rewrites.

## Points of agreement

| Recommendation | Learning | Content | Curriculum | Product | Personas |
|---|:-:|:-:|:-:|:-:|:-:|
| Learner commits a verdict before reveal | ✔ | ✔ | | (✔ draft review) | ✔ |
| Learner flags lines and writes their own review, then compares with the expert's | ✔ | | | ✔ | ✔ |
| Missed concepts come back (review queue, spaced re-test on a sibling snippet) | ✔ | | ✔ (`variant_of`) | ✔ | ✔ |
| Smell and bug glossary linked from the verdict card | ✔ | ✔ | | ✔ | ✔ |
| Less post-reveal prose; drop the word floors | ✔ | ✔ | | | |
| PR-diff and AI-generated-code content | (later) | | ✔ | | ✔ |

## Disagreements and rulings

- **PR diffs now or later.** The learning reviewer says later, because diffs need a new format. The curriculum and personas reviewers say convert 48 slots now. *Ruling:* define the diff format before the main wave, but pilot only 1 slot per cell (12) and expand to 48 once the pilot reads well.
- **Timed drills.** The learning reviewer rejects them because timers reward guessing. The personas reviewer wants an interview timer. *Ruling:* no timer in the default flow. An optional interview mode is low priority.
- **"Lock in" button.** The product reviewer wants it dropped. The learning reviewer wants a required commitment. *Ruling:* these fit together. Autosave question answers and drop Lock in, but require the verdict tap before reveal, with a "skip, just show me" link whose use is recorded.
- **Random Next vs an ordered path.** The learning reviewer keeps random interleaving. The personas reviewer wants placement and an order for day 1. *Ruling:* a one-time placement question (level, language) sets the default filters. Within those filters the pick stays interleaved, with a clean snippet at least every 5 and due re-tests injected.
- **800 snippets.** *Ruling:* follow the curriculum reviewer. Keep 800 as the ceiling, build a core of about 320 first, and write the rest after some weeks of use, aimed at what the learner missed.
- **AI feedback.** All five keep the ban on AI as grader. An optional "second opinion" on the learner's own written review, shown only after self-assessment and never stored as correctness, is acceptable but low priority.

## Roadmap

### Phase 0: small fixes (each S effort)

1. Line questions: require every pick to land in range, or cap picks at the number of accepted lines (`questions.ts:43`). Today picking all five country checks in `py-mid-017` always scores.
2. Peeking uses up the queue: let Next pick from all unrevealed snippets (new ones first), record "opened" only after real interaction, and show 2–3 Continue items.
3. Rename topic labels neutrally (e.g. "Logic and control flow"). Use one word for a started snippet: Browse says "Read", Home says "opened, not revealed".
4. Add a "What next" block after reveal: Next, "More like this: <tag>", Continue, and "N missed". Fix the empty-queue dead end (`Exercise.tsx:262-272`).
5. Move the note field under the verdict, show notes on Browse rows, include them in search, and show the note when a snippet is reopened.
6. Fix the gold content:
   - ts bug class and its MDN reference
   - the Q3 leaks in ts and node
   - option-length tells (py Q1, react Q1 and Q2) and ts Q1's joke distractor
   - node severities: the L21-25 `timingSafeEqual` praise should praise the length check instead, and L78-81 is `design`, not `nit`
   - react: cut Q3
   - py improved code: return early and use a `Rate` NamedTuple
7. Move the content rules filed under amendment A6 (progress merge) to a content amendment.
8. Add a `?` keyboard help sheet, `n` for Next, and 1–5 to pick options.

### Phase 1: the core loop change

1. **Your call before reveal (H/S):** Bug / Smell / Looks fine, plus Guess / Leaning / Sure. It needs no new content, because correctness comes from `kind`.
2. **Flag lines and write your own review (H/M):** up to 5 flags, each with a severity and a one-line comment. After reveal, "You" threads appear next to the expert threads. Matching uses the expert ranges widened by one line, plus a self-check of caught / partly / missed for each expert comment.
3. **Order: call, then questions, then reveal.** This separates "found it unaided" from "found it with help". The gold questions currently lead the learner straight to the answer.
4. **Staged reveal:** open on a Compare block (your call and flags against the expert's), then the review, then the write-up starting at "What to notice".
5. **Replace topic accuracy with skill rates:** hit rate per kind, false-alarm rate on clean snippets, calibration by confidence, and a re-read list of answers marked "Sure" that were wrong.
6. **Short answers:** replace the binary self-grade with a 2–3 point checklist (`must_mention`), and keep self-grades out of the auto-graded stats.

### Phase 2: give the learner a reason to return

1. A review queue of missed concepts, re-tested on a sibling snippet in a different language or domain, with spacing counted in exercises.
2. "More like this" chips, each with a count of unrevealed matches.
3. A workout of 3, 5 or 10 snippets ending in a summary. A "Triage 10" variant (call plus one flag, then a mini reveal) works with short snippets. No streaks.
4. First-run placement.
5. A glossary of smells and bug classes, linked from the verdict card and the review threads.

### Phase 3: decide before the main generation wave (time-sensitive)

**Schema additions** (from the content and learning reviews):
- `variant_of` / `resembles` (needed for re-tests and for contrasting clean cases)
- a rationale for each multiple-choice option
- `false_alarm` on trap snippets
- `must_mention`
- `notice_first`
- line questions that accept a set of lines
- question ordering locks
- `path` overlays

**Authoring rules:**
- Drop the write-up word floors and keep the ceilings. Each point gets one home.
- Reviewer-driven caveats go to the harness NOTES.md, not to learner prose.
- All options have the same shape, and the validator warns when the correct option is uniquely shortest or longest.
- No doc comment that states the invariant the bug breaks.
- At most 2 stacked threads on one block.

**More gold snippets:** a junior gold, a non-trap clean gold and a Node JavaScript (ESM) gold. Demote `py-mid-017` to "format example".

**Plan changes** (from `improve-curriculum.md`):
- **Remove about 125 low-yield slots:** cartoon names, boolean tails, nesting templates, extra magic literals, textbook Fowler smells, surplus open-redirect and secrets slots.
- **Add:** a "plausible but wrong" (AI-style) family of 32, React accessibility 8, React 19 and server components 9, Unicode 6, SSRF / command injection / JWT / mass assignment 9, SQL semantics 9, asyncio 8, Node operations 7.
- **Clean mix:** traps 73 → about 110, showcases 151 → about 90, and a new "approve with nits" type.
- **Smell floor:** drop the 280 floor (aim for 28–30%), and cap repeats by mechanism.
- **Version baselines:** React 19 and Node 22 LTS.
- **New formats:** a pilot of multi-file snippets for the 32 cross-module smells, and the 12-slot PR-diff pilot.

### Phase 4: later

- After reveal, show the proof: the test, red on the original and green on the fix, captured at build time.
- Mentor sharing: copy link, shared sets, and a discussion mode.
- Export of progress and notes as .json and .md.
- An optional interview mode.
- An optional AI second opinion.
- A reset-progress control, which needs an epoch field so it works with sync.

## Cuts

- The "Show kind before reading" setting: merge it into Practice mode, and keep those exercises out of the detection stats.
- The Practice-mode switch in Settings, which duplicates the one in Browse.
- The "Next in list" chevrons, except when the learner came from a filtered Browse list.
- The tags row and the write-up's Verdict subsection, which repeat the headline.
- The diff view as the default for smell rewrites. Keep Diff as the default for bugs only.
- The rule that trap snippets must ask "Is there a bug here?". The universal pre-reveal call replaces it.
- About 125 plan slots, and the 35% smell floor.
- **Considered and rejected:**
  - smell-name flashcards: naming a smell is not spotting it
  - timed drills in the default flow
  - predict-the-output as a separate mode: the trace questions already cover it
  - PWA install: the artifact frame can't register a service worker
  - print/PDF
  - a 5th language
