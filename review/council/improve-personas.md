# Improvement council: personas and the product bet

Lens: red team the product bet through four learner personas and the competitive landscape. Review only; no file other than this one was edited.

Evidence used: `docs/spec.md`, `docs/amendments.md`, `src/screens/{Home,Browse,Exercise,Settings}.tsx`, `src/components/{Reveal,Questions,Writeup}.tsx`, `src/lib/{library,prefs}.ts`, `src/progress/types.ts`, the four gold snippets under `content/`, `plan/slots.yaml` (800 slots), and the screenshots in `e2e/screenshots/` (looked at: desktop home, exercise, review threads, write-up diff, settings dark; phone review, questions, browse).

## Verdict

The content bet is right and better than the competition. Every snippet has a harness that proves the bug or proves the refactor preserves behaviour, clean "trap" snippets break the "every snippet has a bug" habit, and the write-ups teach a *reading path* ("start at the sinks", "start with the signature"), not just an answer. I found no competitor I could verify doing all three.

The product loop around that content is the weak part, and it is weak in ways that decide day-30 retention:

1. **The learner's core act leaves no trace.** The skill being trained is "find what a reviewer would flag". The app never asks for that. Before reveal there is nowhere to write findings (the note field exists only after reveal, `Reveal.tsx:199`), 40% of snippets have no questions at all, and progress is "revealed" counts (`library.ts:113`) plus question accuracy. A learner who reads for ten seconds and presses `r` scores the same as one who reviewed for ten minutes. By day 30 there is no evidence the learner got better, and evidence of improvement is the only honest substitute for the streaks the spec bans.
2. **The task is never stated.** Home says "Read first. Judge second." The exercise screen shows code and a Reveal button (`desktop-exercise-light.png`). Nothing says "review this as if it were a PR: what would you comment on, and would you approve it?" Juniors in particular will read passively, reveal, nod, and learn much less than they think (the generation step is skipped).
3. **Day 1 is random.** Filters default to empty (`prefs.ts:45,68`) and Next picks a seeded shuffle of all unread snippets (`library.ts:82-84`). A junior's first exercise can be the 107-line senior OIDC open-redirect (`node-senior-008`). There is no placement, no ladder, and nothing resurfaces missed material.
4. **The format does not match how review happens in 2026.** Every exercise is a whole file with a one-sentence location context. Real review is a *diff* against *stated intent*, increasingly written by an agent. `plan/slots.yaml` has zero diff/PR-format slots and no slot about AI-generated code failure modes (the two "generated" hits are a request-id bug and a property-test generator). Newer competitors are built entirely around this.

None of these require breaking the spec's spirit. The highest-leverage fixes are cheap: a universal "Approve / Request changes" decision, a pre-reveal findings box, and a "did you catch it?" self-check against the expert threads.

## 1. Personas

### (a) Priya, junior, 8 months in, intimidated by PR reviews

**Why she opens it on day 1.** Her tech lead's comments feel like a foreign language, and she approves PRs she does not understand because she is afraid to ask. A private, no-account place where nobody sees her mistakes is exactly what she wants. "No accounts, no social" is a feature for her.

**Delights.**
- The review thread cards (`desktop-review-threads-light.png`) are the single best thing for her: they show *how a reviewer talks*. "Six rates encoded as nested branches with bare numbers. This is data dressed up as control flow." She will copy that voice into her own reviews. The `question` severity ("Is that acceptable for checkout totals?") models a polite way to raise doubt, which is precisely her fear.
- Praise comments. Learning that reviewers say "this is good, keep it" is reassuring.
- Clean traps like `react-mid-006` ("A per-run ignore flag makes late responses harmless") teach her that "I found nothing" can be the right answer.
- Phone-first layout: she will do this on the train.

**Bored, confused, annoyed.**
- First tap on "Next exercise" with no filters can land her on a senior snippet. Even a mid snippet like `ts-mid-001` (boolean short-circuit with stale expiry) is hard at 8 months. Failing the first one is the most common way to lose a beginner.
- She does not know what she is supposed to do while reading. There is no prompt, no checklist ("check boundaries, nulls, error paths, names"), and no place to type "I think line 28 is wrong". So she reads, feels lost, reveals.
- Vocabulary on the verdict card (`phone-review-light.png`): "Repeated Switches", "Split Phase", "Primitive Obsession". The tags are mono-font slugs with no gloss. She does not know what they mean and there is no glossary.
- On phone, after reveal, Code / Review / Write-up are three tabs. The write-up refers to "line 23" while the code is in another tab.

**The moment she quits.** Around exercise 5 to 8, after three reveals where she found nothing and the write-up found four things. She has no way to see that she found *one* of them, so it feels like 0%. The Home "Question accuracy by topic" table (`desktop-home-light.png`) shows "Logic bugs 1 of 2, 50%": a grade, not a sense of progress.

**Day 7.** Only if Home offers something small and specific: "3 short junior exercises today" or "2 you missed last week, try again". Today Home offers the same random button and progress bars that move about 1% per session (75 junior snippets per language).

**Day 30.** A trend she can see: "you now catch off-by-one and falsy-zero bugs 4 out of 5 times; error handling is your gap". And transfer: she wrote a real PR comment in the app's voice and her lead said "good catch". The app cannot produce the second, but it can make it more likely by having her *write* comments before reveal.

### (b) Marcus, mid-level, preparing for a senior promotion or senior interviews

**Why day 1.** Code review is now a real interview format. HackerRank and CodeSignal both document a code review question type in their interview products (sources below). His promotion packet needs "raises the bar in review". He wants volume and the senior track.

**Delights.**
- Senior write-ups that weigh alternatives. `node-senior-008` Q3 is excellent: it proposes the *obvious fix* (`hostname.endsWith('ledgerly.example')`) and makes him find that it is the same mistake from the other end. That is senior-interview material and it is rare.
- "What to notice" sections teach a reproducible method ("start at the sinks, trace backwards"). That is what interviewers listen for.
- Canonical smell and refactoring names give him vocabulary to sound senior.
- Practice mode filters (topic, kind) let him drill security or concurrency.

**Bored, confused, annoyed.**
- No timer and no structure that resembles the interview: in an interview he must find issues under time, *prioritise* them, and say "I'd block on this, the rest are nits". The app never asks him to rank or decide.
- Questions are well made but narrow. Two MCQs and a line pick do not measure "did you find the open redirect *and* the state-cookie collision *and* the swallowed provider error". He wants to know whether he found what a senior would.
- He cannot see the harness. He is the persona most likely to doubt a claim ("is `round(2.675, 2)` really 2.67?") and the proof exists in `verify/` but is invisible.
- Senior is only 50 per language. At 3 a day he exhausts his language's senior track in under three weeks.

**Quit moment.** When he realises the app cannot tell him whether he is reviewing at a senior level. He passes most questions, but questions are not the job.

**Day 7.** An interview mode: 10 minutes, write your top findings in priority order, pick Approve or Request changes, then see the expert's ranking. **Day 30.** A calibration readout: "your block/approve calls matched the expert 80% of the time; you over-flag nits on clean code" (the actual senior signal).

### (c) Dana, staff engineer, reviews 10 PRs a day, wants to stay sharp and mentor

**Why day 1.** Curiosity and mentoring. She is not short of code to read; she is short of *curated, explained* examples to hand to juniors.

**Delights.**
- The quality bar. She will check the senior snippets for nonsense and find little to complain about; the OIDC snippet's praise comments (`timingSafeEqual` with length guard, session rotation) are things she would say herself.
- Clean code and "looks wrong but is correct" traps (`plan/slots.yaml:9529`, timing-safe compare where the length is not secret). These are the exercises seniors actually find interesting, because they test judgment, not pattern-matching.
- Hash routes give each exercise a stable URL (`#/s/<id>`), and revealed state is per-device, so a link she sends opens cold for the recipient.

**Bored, confused, annoyed.**
- Junior and most mid snippets are too easy for her own practice; she reads them in a minute. The app has no "hard only" ordering beyond the senior filter.
- Nothing supports mentoring explicitly. No "copy link" button, no way to make a set ("these 8 for our new hires' first month"), no printable discussion prompts. Spec bans social, but mentoring through links is not social.
- Whole-file exercises do not exercise her real skill: reviewing a 40-line diff in a 2,000-line system, deciding what is out of scope, and writing a comment that a junior will act on rather than resent.

**Quit moment.** After 4 or 5 sessions. She will not churn angrily; she just will not come back for herself. She may keep it as a resource to send people.

**Day 7 and 30.** For herself: senior-only diff-format exercises and "write the comment" practice (compare her wording with the expert's). For mentoring: shareable sets and a "discussion" view that shows the code plus questions but holds the review until the group is ready. If she adopts it as a mentoring tool, she brings juniors, which is the only growth channel a no-social app has.

### (d) Sam, mostly reviews AI-generated code now

**Why day 1.** His job changed. Agents write the first draft; he decides whether it ships. He has read that reviewing generated code needs different reflexes, and he is looking for practice. Several 2025-2026 products target him directly (DiffDojo, CodeAudit, LearningTo.co, PlayMerge; below).

**Delights.**
- The clean traps matter even more for him: AI-assisted review drifts into either rubber-stamping or reflexive nit-picking, and the traps train against both.
- Bug classes that agents commonly produce are in the catalog: missing await, swallowed exceptions, tests that assert nothing, over-mocking, retries without idempotency.

**Bored, confused, annoyed.**
- The single most important AI-era question, "does this do what was asked?", cannot be posed. The context line says where code lives ("Pricing helper in a Django storefront"), not what it was supposed to do. Generated code is usually plausible and idiomatic; its failures are intent mismatches, scope creep, silently changed behaviour, and reinvented helpers that already exist. None of that is in the catalog.
- No diff. He reviews diffs all day.
- No approve/reject decision, which is the one thing he actually outputs.
- Polished, harness-verified snippets look like good human code. Generated code has a different texture (over-commented, defensive in the wrong places, generic names, broad try/except). The "no tells" rule is right for bugs but there is no strand where *that* texture is the subject.

**Quit moment.** Day 1 or 2, when he sees it is a classic smell-and-bug trainer, which he associates with "how we reviewed in 2020". He will try DiffDojo instead.

**What would bring him back.** A labelled "Changes from an agent" strand: requirement stated in the context, a diff, and issues like intent mismatch, an unrequested behaviour change, a test that mirrors the implementation, an unnecessary new abstraction. The content rules still apply (it must parse and type-check, the harness proves the mismatch), so a "hallucinated import" is out but "real API used with the wrong semantics" is in.

### What the four have in common

All four want the same three things the app lacks: a stated task, a record of what *they* found, and a reason to come back that is not a streak. Only (c) is unlikely to be a long-term daily user, and (c) is the best distribution channel for (a).

## 2. Competitive landscape

Verified means I opened the source page or a vendor help page states it. Where I could only see a search snippet or a vendor's marketing claim, it says so.

| Product | What it does (verified unless marked) | Borrow? |
| --- | --- | --- |
| **Secure Code Warrior** | Security challenges: identify the vulnerability, locate the insecure code, choose the fix; formats include multiple-choice fixes, walkthroughs, timed quizzes, tournaments. Vendor pages; challenge counts conflict between pages (marketing). AI challenges where a simulated AI assistant produces code to review: **unverified** (page returned 522; only a search snippet). | "Choose the right fix among plausible wrong fixes". The app already writes wrong fixes into harnesses (A5) but never shows them to the learner. |
| **PentesterLab code review** | Read a small app's source, find the weakness; "Easy, under 1 hour"; PRO subscription. How answers are checked: not stated. | Longer multi-file reads. Low priority. |
| **Hack The Box secure coding** | Find and fix vulnerabilities in source (Python, JS, C/C++). Whether fixes are checked by execution: not stated. Date likely Sept 2025 (screenshot filename only). | Not much beyond SCW. |
| **CodeSignal Interview** | A Code Review question type: participants view files, add comments, diff view of added/modified/deleted files. | Diff view with intent; comment-writing as the answer. |
| **HackerRank Interview** | Code review questions where the candidate comments to improve someone else's code; answers can be scored automatically or manually. | Confirms (b)'s need: comment-writing under interview conditions. |
| **Exercism** | Human volunteer mentoring plus automated analyzers that return mentor-style comments, and representers that normalise solutions so equal approaches get the same feedback. | The representer idea transfers: map a learner's free-text finding onto the expert's comment set (by line range plus self-check, no AI needed). |
| **Refactoring Guru** | Free smell and refactoring catalog grouped into families (Bloaters, Change Preventers...); paid course: 21 smells, 66 refactorings, examples in Java, C#, PHP. | A glossary: each canonical smell/refactoring name on the verdict card should link to a short in-app definition. |
| **CodeAudit** (code-review-trainer.pages.dev) | Click the lines you think contain bugs, "no hints", then explanations; AI-generated code; 156 challenges across 8 topics; free; leaderboard link. Its user counts and "94% say it improved" are unverifiable marketing. | Line clicking as the default answer on every snippet (the app only does it inside line questions). |
| **DiffDojo** | Daily AI-generated PR plus the requirements it claims to implement; learner leaves comments and approves or requests changes; graded against a canonical review, "deliberately generous", credit for real problems in your own words; false claims cost you; approving clean PRs is graded; signed-in profile shows catch rate per failure category and blind spots; recommends challenges in your weakest category. Whether matching is AI or rules: not stated. | Nearly everything: verdict decision, requirements as context, catch rate per category, weakest-category recommendations. This is the closest competitor and it is aimed at persona (d). |
| **LearningTo.co** | Scenario-based: PR review under a timer, flag lines, write analysis; scored on reasoning, severity prioritisation; debrief with found/missed, letter grade, ship/block verdict; an 8-scenario AI Code Review course (hallucinated imports, misleading AI tests, CI and MCP risks). Grading method not stated. | Ship/block verdict, found/missed debrief, severity ranking. |
| **PlayMerge.ai** | Real PR diffs, merge or reject, some human-approved, some AI-generated; scoreboards and difficulty tiers; "under 5 minutes a day"; open source; launched 2025. | The 5-minute daily-decision format as a session shape (without the scoreboard). |
| **HolyNit** (May 2026) | Review real PRs, compare your review with experienced engineers'; feedback and a performance score; subscription. Grading method not stated. | Side-by-side "your comments vs expert comments". |
| **DeepLearning.AI "AI Code Review"** (with Qodo) | ~1 hour, 8 lessons, about using AI for review and building a review agent; triage by risk, recurring failure patterns. | Not a competitor for practice; confirms the AI-era topic list. |
| **Academic** | Ardic and Tuzun, a serious game for teaching code review (2024, J. Softw. Evol. Process; CRSG tool demo at ESEC/FSE 2020). | Not read in full; cited for completeness only. |

**What the app is missing, in order of how often competitors have it.**
1. A decision: approve / request changes (DiffDojo, LearningTo.co, PlayMerge).
2. The learner's own findings recorded and compared with an expert set, giving found/missed/false-positive (DiffDojo, LearningTo.co, HolyNit, CodeAudit by line).
3. Catch rate per category over time and "your weakest category" recommendations (DiffDojo).
4. Diffs with stated intent or requirements (DiffDojo, CodeSignal, PlayMerge, HolyNit).
5. AI-generated-code failure modes as a named strand (DiffDojo, LearningTo.co, CodeAudit, SCW unverified).
6. A short daily shape, "5 minutes" (DiffDojo, PlayMerge).

**What the app does better, and should double down on.**
1. **Proof.** Per-snippet harnesses: bug tests fail on the original and pass on the fix, must fail on plausible wrong fixes and on a stub (A5); characterization tests recorded from the original. None of the competitors I could verify claims this. Competitors built on AI-generated planted bugs are exactly where a learner cannot trust the answer key. Make the proof *visible*.
2. **Clean code and traps as first-class exercises** (224 of 800 slots). Competitors mostly assume there is always a bug. DiffDojo grades approving clean PRs, so this is not unique, but 28% clean with "looks wrong but is correct" traps is unusually strong.
3. **Smells and refactoring, not just bugs.** Most competitors are bug or security hunts. Refactoring judgment (when to Split Phase, when not to over-engineer) is what separates mid from senior reviewers, and only Refactoring Guru-style catalogs teach it, statically.
4. **Reading-path pedagogy.** "What to notice" teaches *where to look first*. I did not find this structure elsewhere.
5. **Breadth and depth of explanation.** 800 snippets, write-ups up to 1,000 words with trade-offs and alternatives, versus "explanations for each bug" elsewhere.
6. **Privacy and calm.** No account, no leaderboard, no notifications. For persona (a) that is the reason to choose it.

## 3. Challenging the bans

### No AI grading

- For keeping it: grading by an LLM is non-deterministic and can be confidently wrong, which violates the spec's first principle ("a wrong explanation costs the learner more than a missing feature"). It also tempts the learner to write for the grader, adds a dependency, cost, and privacy question, and undercuts the calm.
- For relaxing it: free-text review is the real skill and the only way to grade it at scale is a model or self-assessment. Personas (b), (c), (d) all want "how close was my review to the expert's?" Competitors offer this.
- **Recommendation: keep it banned as the grader; allow an optional comparer.** Order of operations: learner writes findings before reveal; reveal; learner self-marks each expert comment caught / partly / missed (deterministic, no AI). Only then, behind a setting that is off by default, an "Ask for a second opinion" button sends the learner's text plus the expert review and harness facts to a model, which may only map the learner's findings to expert comments and list any learner claim not covered, labelled "possibly a false positive, or something the review didn't cover". No score, no grade, nothing stored as the record of truth; the self-check stays the record. If the app is published as a claude.ai artifact, the runtime's "ask Claude" capability would avoid a server; otherwise bring-your-own key. Never generate new snippets or new explanations.

### No code execution

- For keeping it: running Python, Node and React in the browser is heavy (Pyodide, WebContainers), fragile on phones, and it changes the exercise from reading to debugging by trial. The spec's skill is reading.
- For relaxing it: persona (b) doubts claims and wants to see the bug happen; the harnesses already exist.
- **Recommendation: keep the ban on running code; relax it into *showing recorded execution*.** At build time, capture each harness's test source and its pass/fail output on the original and on the fixed or improved version. After reveal, a "Proof" section shows: the test, red on the original, green on the fix (or green on both for smells). Zero runtime cost, deterministic, and it advertises the app's biggest advantage. Optionally add a few "predict the output" questions whose answers come from the recorded runs.

### No streaks or points

- For keeping it: streaks punish missed days, push people towards quick, shallow sessions (reveal-farming), and turn a calm reading practice into a chore. Points invite gaming against yourself. The spec's instinct is right.
- For relaxing it: without any return mechanism the app relies entirely on self-discipline; day-30 retention will be poor for (a) and (b).
- **Recommendation: keep streaks and points banned. Replace them with honest skill evidence and gentle structure.** Catch rate per topic over time (from the self-check), a "Review again" queue for missed snippets, a short weekly summary on Home ("this week: 9 reviewed, caught the main issue in 6; async ordering is your gap"), and an optional daily set of three (one short, one medium, one that may be clean). Nothing resets, nothing is lost for missing a day.

### No user-submitted content

- For keeping it: every snippet must pass the harness and the reviewer bar; user content would not, and moderation is a product of its own.
- For relaxing it: 800 snippets written by AI helpers will contain errors no matter how good the pipeline, and the learner currently has no way to say "this write-up is wrong". Mentors (c) want to assemble their own sets.
- **Recommendation: keep the ban on adding snippets. Relax it in two narrow ways:** (1) "Report a problem with this snippet" on the reveal panel, which copies a prefilled report (snippet id, content version, the learner's text) or links to a prefilled GitHub issue, and (2) user-assembled *sets* of existing snippets (a URL like `#/set/py-mid-017,ts-mid-001,...` with an optional title), which add curation without adding content.

### No social features

- For keeping it: leaderboards and feeds would destroy the private, low-stakes space persona (a) needs, and require accounts.
- For relaxing it: mentoring and team "review clubs" are how code-reading skill really spreads, and persona (c) is the only growth channel.
- **Recommendation: keep no feeds, profiles, leaderboards or comments. Allow sharing by link only:** "Copy link" on each exercise (opens cold for the recipient), shareable sets (above), and a "Discussion" display mode for a screen-share: code and questions large, review held behind a click. All stateless; no server.

### Single learner, no accounts

- For keeping it: no auth, no data liability, works from any static host, and the spec's sync design (artifact db or anonymous store plus copy/paste) already covers phone and desktop.
- For relaxing it: only needed for teams wanting aggregate data, which is outside this product.
- **Recommendation: keep.** Note that the spec says the app is for "one engineer". If that engineer is the person who commissioned it, the persona exercise is really "which of (a) to (d) is he?" The roadmap below works for (a), (b) and (d); (c) gets the cheap sharing features.

## 4. Positioning

**Who it is really for.** Engineers between about six months and five years in who have to approve other people's code (increasingly an agent's) and are not yet confident about what to look for or how to say it: persona (a) at the low end, (b) at the top, and (d) across the range. Staff engineers are not the daily user; they are the people who send it to juniors. What the app sells is not "more puzzles" but *trustworthy answers*: every finding is proven by a test, every clean snippet really is clean, and every write-up shows where an expert looks first.

**One-line promise:** "Learn to review code like a senior: realistic snippets with no hints, then an expert review where every finding is proven by a test."

(Shorter: "Read cold. Decide. Check against a review you can trust.")

**The three things that would most improve day-30 retention.**
1. **Make the learner's own review the unit of progress.** Before reveal: an Approve / Request changes decision on every snippet and a findings box (optionally tap lines to attach findings). After reveal: one tap per expert comment, caught / partly / missed. This turns every snippet, not 60%, into measurable practice, kills reveal-farming, and produces the catch-rate trend that shows improvement.
2. **Give every return visit a reason.** Placement on first run (level and language), an ordered path within the track instead of a random shuffle, a "Review again" queue of missed snippets, and a weekly summary that names a weakness and offers the next three exercises for it.
3. **Match the job learners do now.** A PR-mode strand of diffs with stated intent, including changes written by an agent, plus visible test-backed proof after reveal. This is what keeps (b), (c) and (d) beyond week two, and it widens the gap with AI-planted-bug competitors.

## 5. Ranked recommendations

Impact is on day-30 retention and learning; effort is relative to this codebase.

| # | Recommendation | Impact | Effort | Notes |
| --- | --- | --- | --- | --- |
| 1 | **Universal decision before reveal**: "Approve", "Approve with comments", "Request changes" on every snippet. After reveal, compare with the expert decision derived from the review (any `bug`/`security` comment = request changes; clean = approve). | H | S | Kind-neutral, so it satisfies A6 and leaks nothing. Gives 100% of snippets a recorded answer and trains the calibration seniors are judged on, including not blocking clean traps. Needs one front-matter field (`expert_decision`) or a derivation rule. |
| 2 | **Findings box before reveal, self-check after.** A "Your review" text area (optionally tap a line to attach a finding to it) visible while reading. After reveal, each expert thread gets caught / partly / missed buttons, and the learner's findings appear beside the expert threads. Store like short-answer self-grades. | H | M | Reuses the short-answer self-grade pattern (`Questions.tsx`). Restores the generation step for juniors. Base for #4, #6, #9. |
| 3 | **First-run placement and an ordered path.** Ask level and language once (prefill filters), start with a short snippet, order Next by length and difficulty within a track, and make sure a clean or trap snippet appears about every five. | H | S | Replaces the random shuffle (`library.ts:82`) for default use; keep shuffle as an option. |
| 4 | **Catch rate by topic and bug class, with a "Review again" queue.** Home shows catch rate over the last 20 and its trend, the weakest category, and a queue of missed or partly-caught snippets that come back after a few days with a sibling snippet of the same class. | H | M | The honest replacement for streaks. The existing "missed" status filter is a start. |
| 5 | **Show the proof.** After reveal, a "Proof" section with the harness test and its recorded red/green output on original and fix (or green on both for smells). Optionally show one plausible wrong fix and the failing test that rejects it. | H | M | Biggest differentiator; build-time only. Trust matters more because the content is AI-authored. |
| 6 | **PR mode.** A strand of mid and senior slots whose source is a diff hunk plus a PR title and description stating intent; review threads anchor to new-side lines. | H | L | Schema, validator, viewer and harness changes. Start with 24 to 48 slots, not a rewrite of the plan. |
| 7 | **AI-era strand**: "Changes from an agent". New bug and smell classes that still parse and type-check: intent mismatch with the stated requirement, unrequested behaviour change, test that mirrors the implementation, reinvented helper next to an existing one, over-general abstraction, broad defensive catch that hides failures, real API used with the wrong semantics. Context states the requirement. | H | M | Fits the existing format (context line plus bug or smell); with #6 it is persona (d)'s reason to stay. |
| 8 | **State the task and add a glossary.** One line on the read screen: "Review this as if it were a PR: what would you comment on, and would you approve it?" A collapsible reading checklist for juniors. Smell, refactoring and bug-class names on the verdict card link to short in-app definitions. | M | S | Cheap; mainly for persona (a). |
| 9 | **Optional second opinion from a model**, strictly after the self-check, off by default, mapping the learner's findings to the expert comments with no score. | M | M | See section 3. Keep the self-check as the record. |
| 10 | **Mentor sharing without social.** "Copy link" per exercise, shareable sets via URL, and a "Discussion" display mode that holds the review behind a click. | M | S | Stateless; grows through persona (c). |
| 11 | **Interview mode.** Optional timer (10 or 15 minutes), "rank your top three findings", then the expert's priority order. | M | S | Depends on #2. For persona (b). |
| 12 | **"Report a problem with this snippet."** Copies or links a prefilled report with id and content version. | M | S | Feedback loop for 800 AI-authored snippets. |
| 13 | **Daily set of three and a weekly summary on Home** (one short, one medium, one that may be clean; "this week you caught...") with nothing that resets or nags. | M | S | Shape for the 5-minute user; depends on #2 and #4 for the summary. |
| 14 | **Show plausible wrong fixes as a question type** ("which of these fixes is correct?"), drawn from the wrong fixes the harnesses already reject. | M | M | Borrowed from Secure Code Warrior's fix-choice format; the content already exists in `verify/`. |

## Sources

- Secure Code Warrior challenges: https://www.securecodewarrior.com/products/challenges ; help center on challenge coverage: https://help.securecodewarrior.com/hc/en-us/articles/360035974672-What-vulnerabilities-are-covered-by-Secure-Code-Warrior-Challenges ; Mend docs describing the locate-the-line SQL injection challenge: https://docs.mend.io/platform/latest/get-training-on-typical-vulnerabilities ; AI challenges article (could not load, unverified): https://www.securecodewarrior.com/article/secure-coding-in-the-age-of-ai-try-our-new-interactive-ai-challenges
- PentesterLab Python Code Review 01: https://pentesterlab.com/exercises/python_code_review_01
- Hack The Box secure coding category: https://roadmap.hackthebox.com/changelog/new-secure-coding-challenge-category
- CodeSignal Code Review questions: https://support.codesignal.com/hc/en-us/articles/22434720089495-How-can-I-use-Code-Review-Questions-within-CodeSignal-Interview
- HackerRank Code Review questions in interviews: https://hackerrank-knowledge-base.help.usepylon.com/articles/4634293009-code-review-questions-in-interviews ; Code Review questions (scoring): https://hackerrank-knowledge-base.help.usepylon.com/articles/4262355406-code-review-questions
- Exercism analyzers interface: https://github.com/exercism/docs/blob/9ebe9ee22670251f0e71dee99cfd30d14f0bc7af/building/tooling/analyzers/interface.md ; v3 rationale: https://github.com/exercism/v3/blob/master/docs/rationale-for-v3.md ; mentoring FAQ: https://github.com/exercism/website-copy/blob/master/pages/mentoring_faqs.md
- Refactoring Guru catalog and course: https://refactoring.guru/refactoring ; https://refactoring.guru/refactoring/course
- CodeAudit / Code Review Trainer: https://code-review-trainer.pages.dev/
- DiffDojo: https://dev.to/forqx/reviewing-ai-code-is-most-of-the-job-now-so-i-built-a-gym-for-it-23ep
- LearningTo.co: https://dev.to/cdnsteve/i-built-a-training-simulator-for-the-dev-skills-nobody-teaches-9jo
- PlayMerge.ai: https://www.producthunt.com/products/merge-4
- HolyNit: https://peerpush.com/p/holynit
- DeepLearning.AI AI Code Review: https://www.deeplearning.ai/courses/ai-code-review
- Ardic and Tuzun, serious game for code review: https://repository.bilkent.edu.tr/items/7e25cd48-73b9-45a7-affc-11b48d2ebee3 (not read in full)
