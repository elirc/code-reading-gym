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

FINAL REPORT (under 300 words): what you built, test counts per file, anything unfinished, every visible text
or role on Home/Browse/Workout/Settings that you renamed or removed (workstream A owns src/App.test.tsx and
the overseer must fix assertions there), and what workstream A still has to wire (triage short reveal).

ADDENDUM FROM THE OVERSEER: src/App.tsx now has a scroll-to-top effect on screen change (screenKey /
skipScroll, skipped for glossary term links). Keep it when you edit App.tsx.
