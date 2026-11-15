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

FINAL REPORT (under 300 words): what you built, test counts, anything you could not finish, every place you
needed another workstream's file, and any assertion in App.test.tsx you had to delete rather than update.

ADDENDUM FROM THE OVERSEER (round-1 visual review, elihandoff/shots/):
- On a phone (390x844), "Skip and reveal" sits below the fold of the Your review sheet. Keep it reachable
  without scrolling past the comment list (e.g. in the sheet's sticky footer next to the primary button).
- src/components/ShortcutHelp.tsx copy was updated ("Close the open panel"; "r" asks for a call first). If
  your changes alter what r or Esc does, tell the overseer in your report; do not edit that file.
