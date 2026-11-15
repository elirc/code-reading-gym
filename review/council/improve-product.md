# Improvement council: hands-on product and feature review

Reviewer lens: I used every feature as a daily learner and judged each one. Is it worth its complexity, what does a learner miss, and what would make the app something they open every day?
Method: `npx vite build`, then `npx vite preview --port 4500`, then Playwright (Chromium) at 390x844 (touch, isMobile) and 1280x800. I ran it on the real `public/data` (4 gold snippets) and on `e2e/fixtures/data` (7 snippets, including the 218-line `node-senior-012`) through `page.route`. I looked at every screenshot cited below. The preview server was stopped afterwards and port 4500 is free. I edited nothing under `src/ e2e/ scripts/ content/ plan/ docs/`.

Scratch (not in the repo): `C:\Users\Owner\AppData\Local\Temp\claude\b5991c96eac2caf8\f090cefc-ee4c-4ad3-a17a-d7720f9bf16b\scratchpad\`
- Scripts: `lib.mjs`, `phone.mjs` (real data), `desktop.mjs`, `phonelong.mjs`, `peek.mjs`, `lineq.mjs` (fixtures)
- Screenshots: `...\scratchpad\shots\*.png`. Names below are relative to that folder.

## Verdict

The core loop is good, and it is fast. Next exercise is one tap from Home. The code is on screen 0.33 s later because the snippet is prefetched. Reveal is one tap and lands on a well-built verdict. The review threads, the line questions and the write-up are high quality and comfortable to read on a phone. The app has almost no feature bloat: every control does something real.

What stops the app from becoming a daily habit is what happens *around* an exercise:

1. **Looking at a snippet uses it up.** Any visit writes an "opened" record, and Next exercise only ever picks snippets with no record. So paging through with the chevrons or j/k silently removes those snippets from the queue for good.
2. **Nothing brings a learner back to what they got wrong.** Accuracy rows, missed questions, notes and tags are all dead ends: write-only or display-only.
3. **Reveal is the end of the road.** There is no session, no "more like this", and no recap. After the last unread snippet you get "Back to browse", even when a snippet is still half-done.
4. **The answer flow has one step too many.** Lock-in sits below the fold on phones, and context chrome takes about a third of the phone screen even after reveal.

None of these is a correctness bug. They are product gaps, and most fixes are small.

## Feature inventory

| Feature | Verdict | Reason |
| --- | --- | --- |
| Home: Next exercise (seeded shuffle, prefetch) | **Keep, fix the pool** | One tap, 0.33 s to code. But the pool is "no record at all" (`library.ts:83`), so any peek removes a snippet from it permanently (F1). |
| Home: "Read first. Judge second." eyebrow + h1 "Home" | Simplify | The h1 repeats the active nav tab. The eyebrow is nice but uses the space where "today" information belongs. |
| Home: filter summary chips + "Change" link | Keep | Clear. Change goes to Browse, where the filters live. |
| Home: note "status filter not applied" | Keep | Honest copy. |
| Home: Continue card | Extend | Shows only the single most recent opened snippet (`library.ts:88`). Should list the 2 or 3 most recent, or fold opened snippets back into Next (F1). |
| Home: progress by track / by language meters | Simplify | Seven meters fill the phone screen below the fold, and they barely move day to day (1 of 300). Collapse them into one compact grid, and use the space for a daily or session line (N2). |
| Home: question accuracy by topic | **Extend** | The most useful number in the app, and a dead end. Rows are not links (`Home.tsx:245-253`). Make each row open "missed in this topic" (N3). |
| Browse: search (titles; headlines and tags after reveal) | Keep | Spoiler-safe, and the hint explains it. Extend it to search your own notes (N6). |
| Browse: language / track / length / status chips | Keep | Cheap and clear. On a phone they sit behind a Filters button, which is right. |
| Browse: status "Missed a question" | Keep, surface | This is the review queue, but it is buried in Browse filters. Promote it to Home (N3). |
| Browse: Practice mode switch (also in Settings) | Keep one place | The same switch is in Browse (`Browse.tsx:152`) and Settings (`Settings.tsx:335`). Keep it in Browse, where its effect is visible. |
| Browse: topic / kind filters (practice mode) | Keep | Serves the spec's "I only want smells today". |
| Browse: row headline after reveal, bookmark icon | Keep | Good recall cue. Add a note marker (N6). |
| Browse: "Show 60 more" paging | Keep | Needed for 800 rows on a phone. |
| Browse status word "Read" | **Rename** | "Read" means "opened, maybe for a second". Home says "opened, not revealed" (`Home.tsx:202`), and Browse says "Read" (`Browse.tsx:39`). Use "Started" or "In progress" everywhere. |
| Exercise: title, meta (lang · track · lines · ~min) | Keep | Useful. "about 14 min" sets expectations well. |
| Exercise: context line + Show/Hide context | Simplify | Auto-collapses only while the questions sheet is open (`Exercise.tsx:246`). After reveal it re-expands and pins 136 px (F4). |
| Exercise: Wrap, A−/A+ toolbar | Keep | Right place for them. Font size persists. |
| Settings: code font size + wrap (duplicates of the toolbar) | Cut or keep as a mirror | Same prefs as the toolbar (`Settings.tsx:297-324`). Harmless, but it is a second place to maintain. |
| Exercise: Jump to line (>60 lines) | Keep | Works well on the 218-line snippet (`pl-04-jump-150.png`). |
| Exercise: Copy code | Keep | Cheap. Useful for running the code locally, which the spec rules out in-app. |
| Exercise: click line number to highlight | Keep, extend | Highlights are lost on navigation and are private scratch marks. They are the natural seed for "draft my review" (N1). |
| Exercise: chevrons "Previous/Next in list" | **Simplify** | A second "next" concept beside the "Next exercise" button (`Exercise.tsx:265` vs `:308-313`). It is also what burns snippets (F1). |
| Exercise: Bookmark | Keep, extend | Works. Only visible as a Browse filter, never on Home. |
| Questions sheet: mcq / multi / line / short | Keep | The line questions are excellent on a phone (`lq-02-line-picked.png`). |
| Questions: "Lock in answer" + "Change answer" | **Simplify** | Lock-in is mostly ceremony. Any complete non-multi draft counts at reveal anyway (`Exercise.tsx:176-179`). On a phone it is below the fold for most mcq (F3). |
| Questions: step buttons 1/2/3, "N of M locked in" | Keep | Clear. |
| Reveal review button | Keep | One tap. Drops to an outline while the sheet is open (good). |
| Verdict card (kind, topic, headline, tags, smells, refactorings, score) | Keep, fix copy | "Clean · Logic bugs" contradicts itself (F6). |
| Question results with explanation | Keep | Strong. |
| Self-grade "I had it / I missed it" | Keep | Required by the spec. Prompt for it at reveal, otherwise short answers never count (F8). |
| Annotated copy with threads, Comments only, expandable gaps | Keep | The best surface in the app. "Comments only" plus "Show lines 1–11" is a good design. |
| Write-up tab | Keep | Reads like a good blog post (`p-13-writeup-top.png`). |
| Write-up: Improved / Diff / Original toggle | **Keep, smarter default** | The diff is excellent for a 1-line bug fix (+1 −1) and noise for a rewrite (`py-mid-017`: +60 −27, `d-08-diff.png`). Default to Diff for bugs and Improved for smells (`Writeup.tsx:287`). |
| Write-up "Verdict" section | Keep | Slightly repeats the card, but it adds the reasoning. |
| "Go deeper" references | Extend | Books and docs only. No links to other snippets in the library (N4). |
| Note ("Your note") | **Extend** | Saved reliably now, but write-only. It sits at the very bottom of Review *and* of Write-up, is never shown again before a re-read, is not on Browse rows, and is not searchable (F5, N6). |
| Desktop split pane + splitter | Keep | Good at 1280. |
| Phone tabs Code / Review / Write-up | Keep | Correct. |
| Keyboard r, q, j, k, / (Shift-insensitive) | **Extend** | They work, but nothing in the UI tells you they exist. There is no `n` for Next exercise after reveal, no 1–5 to pick options, and no Enter to lock (N5). |
| Skip links | Keep | |
| Settings: theme | Keep | |
| Settings: "Show kind before reading" | **Simplify / merge** | The spec's reason for it ("I only want smells today") is served by the practice-mode kind filter. On its own it is an "easy mode" hint label. Merge it into practice mode as "Show kind on rows and while reading" (F9). |
| Settings: sync status line | Keep | Honest states. |
| Settings: Copy progress / Paste progress / Import | Keep, extend | Works. Add "Download file" and a readable notes export (N8). There is still no reset (still open). |

## Friction findings, ranked

### F1. Paging or peeking permanently removes snippets from Next exercise (major)
- Where: `src/screens/Exercise.tsx:97` (`ensureOpened(id)` on every successful load), `src/lib/library.ts:83` (`pickNext` keeps only `!progress[m.id]`), `library.ts:88-99` (Continue shows one snippet).
- Repro (`peek.mjs`, fixtures, phone): open `py-junior-004` and tap "Next in list" three times. Home goes from 7 unread to "3 unread snippets match your filters". Continue shows only "Session countdown". The other three (Retry delay schedule, Shipping cost calculator, Paginated list helper) are now "Read" and will never come from Next exercise again. They are reachable only through Browse → Status: Read. The same happens with j/k on desktop. `desktop.mjs` stranded `ts-junior-003` with one `j` press, and the final state says "You have opened every snippet that matches your filters" while one snippet was never done (`d-10-home-all-done.png`).
- Why it matters: at 800 snippets, a learner who skims a few titles a day steadily drains their queue without ever noticing.
- Fix (S): have `pickNext` draw from "not revealed", new ones first, then opened ones oldest-first. Alternatively, record "opened" only after the learner interacts (scroll, a question, or about 20 s on screen). Show the 2 or 3 most recent opened snippets under Continue.

### F2. The end of an exercise has one next step, and at the end of the queue it is a dead end (major)
- Where: `Exercise.tsx:262-272`.
- After reveal the only forward action is "Next exercise" (a random unread snippet). Nothing offers: retry the questions you missed, see more with the same smell or bug class, or open what you left half-done. When nothing is unread you get "Back to browse" (`d-09-all-done-exercise.png`), even though a started snippet is still open and missed questions exist.
- Fix (S/M): after reveal, show a small "What next" block under the note:
  - "Next exercise" (primary)
  - "More like this: <tag>" (N4)
  - "Continue: <title>" if one exists
  - "N missed questions to review" (N3)

  At queue end, replace "Back to browse" with Continue or Review missed.

### F3. Answering on a phone: Lock-in is below the sheet fold, and the extra step buys little (major for daily use)
- Where: `src/components/Questions.tsx` (`qactions` after the options), `Exercise.tsx:143-146`, `:176-179`.
- Measured (`lineq.mjs`): on `py-mid-017` Q1 (mcq, 4 options) the Lock in button is not visible without scrolling the sheet (`q1-lock-visible: false`). On `react-mid-006` Q2 the selected option fills the visible sheet and Lock in is off-screen (`p-05-q2-answered.png`). Each question costs pick + scroll + lock + "Next question", so 4 actions. Meanwhile a complete mcq, line or short draft already counts at reveal without locking, so lock-in mainly protects against… nothing visible.
- The sheet takes 326 to 367 px, which leaves 239 to 280 px of code (about 8 lines). Most mcq ask about lines you then have to scroll to (`p-04-questions-open.png`).
- Fix (S): save answers on change (persist drafts as answers) and drop Lock in / Change answer. For multi, count whatever is ticked at reveal, and show "Q2: 1 box ticked, counted as your answer" in the results. Make the action row sticky at the bottom of the sheet. If lock-in must stay, auto-advance to the next question after locking.

### F4. Phone chrome eats about a third of the screen, also after reveal (moderate)
- Where: `Exercise.tsx:246` (`contextCollapsed` is auto only while the sheet is open), `:320-350`.
- Measured at 390x844 (`phone.mjs`): header 53 + meta/context 136 + toolbar 49 + bottom bar 65 = 303 px of chrome. The code gets 541 px (17 of 40 lines visible). After reveal the 4-line context is pinned again above the tabs, so the review pane is 545 px (`p-10-reveal-top.png`, `p-11-reveal-scroll-*.png`). By then the context has been read and is not needed. "Hide context" is per exercise and resets on the next one.
- 218-line snippet: 11.6 screens of scrolling at 13 px, with 69 of 218 lines wrapped. At 15 px it is 14.7 screens and 82 wrapped (`pl-02-long-mid-15px.png`). That is readable, but every extra pixel of chrome costs more here.
- Fix (S): collapse the context after reveal by default. Remember "Hide context" as a preference. Optionally collapse the meta/context row on scroll down and bring it back on scroll up.

### F5. Notes are write-only (moderate)
- Where: `src/components/Reveal.tsx:199` (note at the end of RevealPanel, below about 4,700 px of review on `react-mid-006`), `Browse.tsx:46-79` (no note marker), `library.ts:35-41` (search ignores notes).
- The placeholder asks "What will you look for next time?", which is a great prompt, but "next time" never shows the note. It does not appear on Home, on the next exercise, on Browse rows or in search. On phones the field sits at the very end of whichever tab you are on (`p-17-note.png`), so most learners will never scroll to it.
- Fix (S): put the note directly under the verdict card (collapsed to one line when empty). Show a note icon and the first line on Browse rows. Include notes in search. Surface it in N6.

### F6. Copy: "Clean · Logic bugs" and topic labels that assert a kind (moderate, cheap)
- Where: `src/lib/labels.ts:15-18` (`logic: 'Logic bugs'`, `refactoring: 'Refactoring smells'`), shown beside the kind pill (`Reveal.tsx:27-28`) and in the Home accuracy table.
- Seen: `react-mid-006` is a clean example and the verdict reads "Clean · Logic bugs" (`p-10-reveal-top.png`). `py-junior-004` reads "Clean · Fundamentals", which is fine. The accuracy table then files a clean snippet under "Logic bugs". In practice mode the "Logic bugs" topic filter returns clean snippets.
- Fix (S): use kind-neutral topic names: "Logic and control flow", "Refactoring and design", "Error handling", and so on.

### F7. Two different "next"s on the exercise header (minor)
- Where: `Exercise.tsx:265` (Next exercise = seeded random unread) vs `:308-313` (chevrons = library order within filters).
- On a phone after reveal, the header chevron "Next in list" and the big "Next exercise" go to different snippets. The chevrons also cause F1. Fix: hide the chevrons unless the learner came from Browse with a filter or search, or label them "Next in Browse list".

### F8. Short answers never count unless the learner finds the self-grade buttons (minor)
- Where: `src/components/Questions.tsx` (QuestionResults), `Reveal.tsx:66-70`.
- The verdict reads "0 of 2 correct, 1 to self-grade". The "I had it / I missed it" buttons are about 1,400 px further down (`p-11-reveal-scroll-2.png`). Ungraded short answers are excluded from accuracy and from "Missed a question". Fix: put the self-grade prompt in the verdict card ("Grade your answer to Q3: had it / missed it").

### F9. "Show kind before reading" and "Practice mode" overlap (minor)
- Where: `Settings.tsx:329-340`, `Browse.tsx:67,152`.
- The spec's reason for show-kind ("I only want smells today") is exactly practice mode + Kind: Smell. Once filtered, the label adds nothing. Two switches with similar spoiler wording in two places is more to understand than it is worth. Fix: one "Practice mode" with a sub-option "also show kind while reading".

### F10. Keyboard flow is half-built and invisible (minor; daily desktop users)
- Where: `Exercise.tsx:190-195`, `App.tsx:57`.
- Tested (`desktop.mjs`): `1` does not pick option 1, Enter does not lock, `n` after reveal does nothing (`n-after-reveal-url` unchanged), `n` on Home does nothing. There is no `?` help and no hint anywhere that r/q/j/k// exist.

### F11. Diff toggle defaults to the full rewrite (minor)
- Where: `Writeup.tsx:287` (`useState<Mode>('improved')`).
- For bug fixes the diff is the whole lesson (`ts-junior-003` +1 −1, `node-mid-005` +1 −1). For smells it is +60 −27 of mostly red then green (`d-08-diff.png`). Fix: default to Diff for `kind === 'bug'`. For smells, consider hiding Diff when changed lines exceed 60% of the file.

### F12. Smaller copy and visual nits
- Home shows "Junior 0 of 0" on the real 4-snippet build (`p-01-home.png`). This is only an issue before the full library ships.
- Bottom-bar "Questions (3)" stays labelled the same while the sheet is open, yet it acts as Close (`p-04-questions-open.png`). Use "Hide questions".
- Line-question hint "Pick up to 5 lines" is fine. The "Selected: line 28" feedback in the sheet is excellent.

## New features, ranked by value to a daily learner per unit of effort

| # | Feature | Impact | Effort | Verdict |
| --- | --- | --- | --- | --- |
| N1 | Fix the queue (F1) + "What next" block after reveal (F2) | H | S | Accept, do first |
| N2 | Workout / session of N exercises with a summary | H | M | Accept |
| N3 | Review queue of missed concepts (topic or tag) | H | S | Accept |
| N4 | "More like this" from tags / smells / bug class | H | S | Accept |
| N5 | Keyboard shortcuts done properly (help overlay, n, 1–5, Enter) | M | S | Accept |
| N6 | Personal notes surfaced: under the verdict, on rows, in search, before a re-read | M | S | Accept |
| N7 | "Draft my review" (own line comments before reveal, side by side with the expert's) | H | M/L | Accept, after N1–N4 |
| N8 | Export progress + notes as a file (JSON) and as readable Markdown | M | S | Accept |
| N9 | Smell / bug glossary linking to examples | M | M | Accept, after content scale-up |
| N10 | "Why was I wrong" view | M | S | Accept as a small change to question results, not a separate view |
| N11 | Focus / zen mode | L | S | Accept only as F4's collapse; reject a separate mode |
| N12 | Code font size and wrap controls | — | — | Already exist; reject anything new |
| N13 | Offline / PWA install | M | M | Defer; host-dependent (the artifact frame cannot register a service worker) |
| N14 | Share a snippet link | L | S | Already works (hash URLs). Add "Copy link" only in the share sheet; low value for a single learner |
| N15 | Print / PDF view | L | S | Reject; a print stylesheet for the write-up is enough if anyone asks |
| N16 | Re-read a revealed snippet cold ("Hide review" / spaced re-read) | M | S | Accept (my idea) |
| N17 | "Today" line on Home: done today, current session, last note | M | S | Accept (my idea; no streaks or points, per spec) |

Sketches:

**N1. Queue + What next (H/S).**
- `pickNext` draws from not-revealed snippets, new first, then opened oldest-first.
- Record "opened" only after interaction.
- After reveal, show a "What next" card under the verdict with: Next exercise · More like this: `flag-argument` (3) · Continue: <title> · Review 4 missed.
- At queue end, show Continue instead of "Back to browse".

**N2. Workout (H/M).**
- Home gets "Start a workout: 3 / 5 / 10" beside Next exercise, using the current filters.
- A thin progress strip ("2 of 5") replaces the chevrons during a workout. Next exercise continues it.
- The summary screen shows each snippet's kind, headline, question score and self-grades, plus "missed topics" with links into N3. Notes written in the workout appear inline.
- Session state lives in `session.ts`. Only the summary's snippet ids need persisting. No streaks.

**N3. Review queue (H/S).**
- Home section "To review": revealed snippets with a missed question, grouped by topic or tag, oldest first.
- Each row: title + headline + "Missed Q2 (line)". Tapping it opens the revealed snippet scrolled to that question's result and explanation.
- Accuracy rows become links to the same filtered list. All of this is spoiler-safe because it only uses revealed snippets.

**N4. More like this (H/S).**
- After reveal, chips for the snippet's tags, smells and bug class, each with a count of *unrevealed* matches.
- Tapping one starts Next exercise constrained to that tag. This is a practice-mode filter the learner opted into by tapping, so it is spoiler-safe.
- The index already carries `tags`. Smells and bug class need adding to `SnippetMeta`.

**N5. Shortcuts (M/S).**
- `?` opens a small sheet listing the keys, with a one-line hint in the desktop exercise header ("Press ? for keys").
- New keys:
  - 1–5 pick an option
  - Enter: lock in or advance
  - `n`: Next exercise (after reveal, and on Home)
  - `w`: Write-up tab
  - `c`: Comments only
  - `b`: bookmark

**N6. Notes surfaced (M/S).**
- Note field under the verdict.
- Note icon and first line on Browse rows; Browse search covers notes.
- On re-opening a revealed snippet, show "Your note" first.
- Home "Recent notes" list (last 5).

**N7. Draft my review (H/M-L).**
- Before reveal, tapping a line number opens "Add comment" (severity optional), stored like answers (no correctness, so no spoiler).
- After reveal, the annotated copy shows the learner's threads beside the expert's, matched by line overlap. A summary reads "You flagged 2 of 4 expert comments; 1 extra".
- This builds the actual skill (writing review comments) and turns the highlight feature into something useful.
- Cost: a new progress field plus merge rules (A6 semantics), and UI in CodeView/AnnotatedCode.

**N8. Export (M/S).**
- Settings: "Download progress (.json)" with the same payload as Copy.
- "Download notes (.md)": one section per snippet with title, headline, note and missed questions.
- Also a "Reset progress" control, which needs an epoch field (see Still open).

**N9. Glossary (M/M).**
- A `#/learn` page listing smells, bug classes and refactorings (the catalog already exists for the validator).
- Each entry has a one-paragraph definition and lists revealed examples, plus "N more to discover" (counts only, spoiler-safe).
- Needs the catalog shipped as data.

**N10. Why was I wrong (M/S).**
- In question results, for a line question, mark the learner's lines vs the accepted range on the annotated copy ("You picked 21; the answer is 28").
- For mcq, show the explanation of the chosen distractor if the content has one. That is a content change: an optional per-option rationale.

**N16. Cold re-read (M/S).**
- "Read again cold" on a revealed snippet hides review and verdict for that visit, and shows the old note afterwards.
- This gives spaced repetition without any scheduling machinery.

**N17. Today line (M/S).**
- At the top of Home: "Today: 2 reviewed · 1 to self-grade · last note: …".
- Replaces the static eyebrow. No streak counters (the spec forbids streaks and points).

## Still open from earlier reviews

- **No reset or "start over" for progress** (app-recheck "Gaps"). With the monotone merge, nothing can be un-revealed. A learner who wants to redo the library has no way to. This needs an epoch/generation field before a Reset button can work with sync.
- **Length predicts kind** (app-spec observations; plan-level). The visible "N lines" is still a statistical tell if `plan/slots.yaml` was not rebalanced. A5 says this is enforced per cell, so verify it once the full library is compiled.
- **app-ux M1 (chrome vs code height)** is fixed for short viewports (520 px page-scroll mode and the line bar), but on a normal 390x844 phone the chrome is still about 36% of the screen and returns after reveal (F4).

Everything else I re-checked from app-ux, app-spec and app-recheck is fixed in the build I ran:
- wrapped-line blank rows and copy
- whole-file tint
- roving tabindex and skip links
- 1024 px breakpoint
- diff tint with line numbers
- Shift+R
- context Markdown
- note saved on change
- load and set timeouts with jittered backoff
- search chip on the exercise screen
