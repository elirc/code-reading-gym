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

FINAL REPORT (under 300 words): what you built, test counts, the number of glossary entries per check, any
entry you were unsure how to map, and anything unfinished.

ADDENDUM FROM THE OVERSEER: src/screens/Glossary.tsx now renders `backtick` spans in definitions and
"Look for" as <code> (withCode helper). Keep it; use it for any new glossary text you render.

ADDENDUM 2 (round-1 pipeline worker's findings, all in files you own):
- docs/authoring.md repeats two sections ("Optional fields" and "Teaching quality"); merge each into one.
- docs/authoring.md says extraction writes the first file to original.<ext>. It actually writes a re-export
  stub, so multi-file entry files need named exports, and Python files in a multi-file snippet must import
  each other relatively (`from .pricing import x`). Fix the text.
- scripts/compile.ts and validate.ts were just changed for multi-file/diff (per-file formatter, tells and
  line checks; joined improved files; dropFileFences in scripts/lib/markdown.ts). Build on those changes;
  scripts/__tests__/formats.test.ts (62 tests) must stay green.
- Workers D and E are writing snippets right now to the keyIdea contract in round2-plan.md section 5. Land
  the Snippet.keyIdea field and its validator rule early, and tell the overseer when it is in.
