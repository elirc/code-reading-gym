# App recheck after council round 1 fixes (commit 6f3a21e)

Reviewer: fresh adversarial pass, report only. Nothing under src/, e2e/, scripts/, verify/, content/, plan/ or docs/ was edited.

Scratch evidence (all runnable):

- `.cache/council-app2/probe.test.ts` — 11 scenario/property tests, all pass; the tests that document a defect assert the wrong behaviour so they pass today. Run: `npx vitest run --config .cache/council-app2/vitest.config.ts`
- `.cache/council-app2/sel.mjs` — Chromium selection-text check for the wrapped-line CSS. Run: `node .cache/council-app2/sel.mjs`
- `npx vitest run src/progress/progress.test.ts` — 54/54 pass.
- `npm run e2e` was not run (machine load); layout findings are from reading code plus the targeted Chromium script.

## Verdict

No blocker. The merge itself is sound and the spoiler rules held everywhere I looked. Five major findings: one regression the fixer introduced (selection copy in wrap mode), three in the synced store, one in clock handling. No "reset all progress" feature exists, so that scenario could not be tested.

## Findings

### M1 (major, regression from the fix) — Selecting and copying wrapped code breaks every indented line in two

- Where: `src/styles/app.css:1178-1194` (`.is-wrap .lc { display: flex }`, `.li`, `.lt`), `src/components/CodeView.tsx:40-48`.
- The fix replaced the old `text-indent` hanging indent with a flex row of two boxes. Flex items are block-level for text serialization, so a selection puts a line break between the indentation and the text.
- Repro (`sel.mjs`, same structure and CSS as the app, Chromium): select the code in wrap mode (the phone default) and copy.
  - Wrap off: `def f(x):\n    if x:\n        return x\n    return None`
  - Wrap on: `\ndef f(x):\n    \nif x:\n        \nreturn x\n    \nreturn None`
- The "Copy code" button is unaffected (it copies `source`). Manual selection, long-press copy and "select a few lines" on a phone all give broken Python.
- Also seen in both modes: an empty line disappears from the selection text (line 4 in the script). I did not check whether that predates the fix.
- Fix: keep one inline flow per line (hanging indent via `padding-left` + negative `text-indent` computed from the indent width), or add a `copy` handler on `.code-body` that writes the selected line range from `source`.

### M2 (major, test quality) — The test that claims to cover M1 cannot fail

- Where: `e2e/regressions.spec.ts:411-414` ("Copying still yields the original text, indentation included").
- It reads `el.textContent` of `.lc`, which ignores layout entirely and would pass for any CSS. It should select a range and compare `getSelection().toString()` (or dispatch a real copy) against the source lines, in wrap mode.

### M3 (major) — A stale tab replaces a remote document on a mere visit, and the recovery depends on localStorage

- Where: `src/progress/ArtifactStore.ts:174-225` (`save` writes the whole record against a `known` map filled only at load), `src/progress/state.ts:173-175` (`ensureOpened` → `persist`), `src/screens/Exercise.tsx:95`.
- This is the accepted "last write wins from a stale tab", but worse than described in two ways:
  1. The trigger is not an edit. Opening a snippet in a tab that loaded before the other device wrote is enough: `ensureOpened` writes `{status:'opened'}` over a revealed document with answers and a note. The repo's own test shows it: `src/progress/progress.test.ts:740-757` asserts `f.docs['py-mid-017'].status === 'opened'` after the visit.
  2. The stated recovery ("the other device still has its record locally") relies on localStorage. In the claude.ai artifact frame localStorage is documented as able to come back empty, so there the remote document is the durable copy and the overwrite can be permanent.
- The 60 s focus/visibility refresh narrows the window but does not close it: the refresh is asynchronous (a read of up to 800 documents), and a click on "Next exercise" during it still writes with the stale `known`.
- Fix: read before write in `ArtifactStore.save` (`doc.get()` → `mergeRecord` with the pending value → `set` only if different), and hand the merged record back to state. One extra read per write, and it removes the stale-tab case entirely.

### M4 (major) — No cap on concurrent writes across documents; retries fire as a herd

- Where: `src/progress/ArtifactStore.ts:174-225`, callers `src/progress/state.ts:82-85` and `243-246`.
- "One write at a time" is enforced per document only. First sync from a device with local progress, or a pasted import, fires one `set` per record at once.
- Repro (`probe.test.ts`, "800 records…"): 800 `save` calls → `maxInFlight === 800`.
- The db contract lists `resource_exhausted` for "too many concurrent writes" and the per-viewer call rate. That code is not in `TERMINAL`, so each document retries once after exactly 1.5 s (no jitter), all together. Repro ("resource_exhausted…"): 300 documents → 600 `set` calls in two waves, status `unavailable`; then a single later success re-fires all 299 failed documents at once (`ArtifactStore.ts:198-201`), `maxInFlight > 250`.
- I could not measure the platform's real thresholds; the behaviour on the client side is certain.
- Fix: a small global queue (4–6 in flight), randomized backoff, and re-kick failed documents through the same queue.

### M5 (major) — Loading the synced store is not time-limited

- Where: `src/progress/ArtifactStore.ts:137-172` (`load`), `src/progress/state.ts:59-87`.
- `col.limit(1000).get()` has no timeout (only `set` does). If it never settles, `load()` never settles, the status stays `connecting` for good, `remoteRead` stays false, and nothing is ever written to the synced store in that tab. Each later focus stacks another hung `load()`.
- Repro (`probe.test.ts`, "load() whose get() never settles"): after 10 simulated minutes the promise is unsettled and `status === 'connecting'`. Settings keeps saying "Local only (connecting to sync…)".
- No progress is lost (the app runs from local), but the contract asks for a time limit of about 10 s and an honest state.
- Fix: wrap `get()` in the existing `withTimeout`, treat a timeout as a transient failure (status `unavailable`), and let the focus refresh retry.

### M6 (major under skew, otherwise minor) — Clock skew resurrects deletions and discards later edits

- Where: `src/progress/validate.ts:15-20` (clamp to `now`), `src/progress/state.ts:151-155` (`nowIso` uses wall clock only), `src/progress/merge.ts:49-56`.
- The clamp protects the device that reads a future timestamp, but the device that wrote it still holds the larger time and wins on its next sync.
- Repro (`probe.test.ts`, "clock skew", two tests): A's clock is right, B's is 60 minutes slow.
  1. A bookmarks at 12:00. B loads, sees the bookmark, removes it ten real minutes later (stamped 11:10 on B). B shows it removed and writes that.
  2. A syncs: its `true@12:00` beats `false@11:10`, A writes the bookmark back.
  3. B syncs again: the bookmark is back on the device that removed it.
  - Same for a note: B's later, longer edit is replaced everywhere by A's older "draft".
- An edit is lost whenever the two devices change the same field within the skew of each other, including when the second edit was made after seeing the first. With NTP-level skew (seconds) this is negligible; with a wrong manual clock or time zone it is routine.
- Fix: hybrid logical clock. Stamp each field with `max(Date.now(), previous time of that field + 1 ms, lastStamp + 1)`, and clamp only absurd futures (say more than 24 h ahead) instead of everything past `now`.

### m7 (minor) — An unlock older than the reveal removes a graded answer from a revealed record

- Where: `src/progress/state.ts:204-206` (`revealSnippet` keeps `existing.at`), `src/progress/merge.ts:25-36`.
- Repro (`probe.test.ts`, "tombstone vs reveal"): both devices hold `q1` locked at t1. Phone (not yet synced) taps "Change answer" at t3. Desktop reveals at t4; the answer keeps `at: t1` and gets `correct: true`. Merge → `status: 'revealed'`, `q1: {cleared: true, at: t3}`. The graded answer is gone and the question shows as skipped, although the reveal was the later action.
- This contradicts A6 ("an answer … is never undone by an older … record") in the one case where the older record is a tombstone.
- Fix: stamp answers with the reveal time when they are finalised, or rank an answer that carries a verdict above a tombstone regardless of time.

### m8 (minor) — Version 1 data resurrects a cleared note or a removed bookmark

- Where: `src/progress/validate.ts:62-69` (missing field time falls back to the record's `updatedAt`).
- Repro (`probe.test.ts`, "v1 import"): this device cleared the note and removed the bookmark at t5. A v1 export whose record has `updatedAt: t9` (because of an unrelated answer) carries `note: 'old note', bookmarked: true`. After import the note and bookmark are back. The same path handles v1 records still in localStorage and v1 documents in the synced store.
- `pickField` already treats a missing time as oldest; the sanitizer defeats that by always filling one in. Leaving the field time unset for v1 input (or using the epoch) would let any timed tombstone win.

### m9 (minor) — Full storage at startup hides progress that could still be read

- Where: `src/lib/storage.ts:17-27` (probe write) and `37-48` (`get` skips native storage when the probe failed).
- Repro (`probe.test.ts`, "full storage at startup"): storage holds a revealed record; `setItem` throws `QuotaExceededError`. `LocalStore.load()` returns `{}`. The data is still on disk, but the learner sees an empty library state for the session.
- Fix: a failed probe write should disable writes only; keep reading through `getItem`.

### m10 (minor) — One damaged record is silently deleted from storage on the next write

- Where: `src/progress/validate.ts:45-50`, `src/progress/LocalStore.ts:56-69`.
- Repro (`probe.test.ts`, "unparseable updatedAt"): a revealed record with a note and a graded answer but `updatedAt: "garbage"` is dropped on read; the next save of any other snippet rewrites the blob without it.
- Fix: salvage with an epoch `updatedAt` instead of rejecting the record.

### m11 (minor) — Long notes and long short answers are truncated or dropped on reload without warning

- Where: `src/progress/validate.ts:9` and `66` (note cut at 10,000 characters), `36-37` (an answer over 20,000 characters of JSON is discarded); `src/components/Reveal.tsx:131-145` and the short-answer textarea in `src/components/Questions.tsx:116` have no `maxLength`.
- In memory and in storage the full text is kept; the next read cuts it. Add `maxLength` to both fields to match the sanitizer.

### m12 (minor, test quality) — A test title says the opposite of what it asserts

- Where: `src/progress/progress.test.ts:740`. Title: "a long-lived tab cannot clobber the other device". Body: asserts that the remote document was replaced, then argues recovery from the other device's local copy. Rename it, or make it true with the M3 fix.

### m13 (minor) — Short viewports put the question sheet after all of the code

- Where: `src/styles/app.css:2048-2083`.
- At heights of 520 px or less (a landscape phone is about 390) the code is laid out in full and the sheet follows it in the page flow. For a line question the learner scrolls up to tap lines and back down to see "Selected: line …" and "Lock in answer". Reachable, but it gives up the spec's "sheet over the code, so line questions can still tap lines". Read from CSS, not run.

### Gaps worth knowing

- There is no "reset all progress" control (`src/screens/Settings.tsx`). With a monotone merge nothing can ever be un-revealed, on purpose; if a reset is wanted later it needs an epoch/generation field, or the synced store will restore everything.
- Writes with no viewer gesture do happen: the write-back after the first read (`state.ts:82-85`), the "opened" record on a visit, and recomputed verdicts (`Exercise.tsx:124-134`). Each is a real state change and happens once, which the db contract allows; none loops.
- `quota_exceeded` disables all sync for the page load, though the contract says writes to existing documents can still succeed at a count cap. `transform_error` is retried although it cannot succeed. Both harmless.

## What I tried that held up

Progress model

- Commutative, associative and idempotent over 20,000 random triples with tombstones, equal timestamps and verdict/no-verdict ties. No counterexample.
- Merge never puts a verdict on an unrevealed record (20,000 random pairs).
- With consistent clocks a tombstone wins over an older value and an old export cannot resurrect it (v2 data).
- Two tabs: every LocalStore write re-reads and merges; storage events are absorbed without a write, so tabs do not ping-pong.
- No write to the synced store before its first read; changes made meanwhile are sent after the merge. The existing test for this would fail against the old code.
- Clamped future timestamps do not cause a write loop between devices or on repeated focus refreshes (traced by hand).
- A reload of the remote racing an in-flight write only causes a redundant write.
- Storage full after startup: memory copy is used, `persistent` turns false, later writes retry. Corrupt JSON: ignored without a throw.
- Ids like `constructor` and question ids like `__proto__` are handled (null-prototype maps, own properties).
- ArtifactStore path and API use match the contract: `await claude.use('db')` / `use('user')`, null handled for either, `data/users/<id>` collection with one document per snippet, per-document serialisation, burst collapse, write only on change, no reload, `limit(1000)` within range for 800 snippets.

Spoilers (read `Exercise.tsx`, `Browse.tsx`, `Home.tsx`, `Questions.tsx`, `CodeView.tsx`, `library.ts`, `validate.ts`)

- Before reveal the DOM carries title, language, track, line count, minutes, context, code and question prompts/options only. No kind, topic, tag or severity in class names, data attributes, aria labels, `document.title` or the URL.
- Search matches the title only until a snippet is revealed. Topic and kind filters apply only in practice mode and are ignored (and not counted) when it is off. The "missed" status filter and the accuracy table use revealed snippets only. The Browse kind pill needs "show kind" or practice mode plus revealed.
- Correctness is absent from localStorage, the synced payload and the export before reveal, including when a record carrying it is handed to the stores.
- The spoiler unit tests check `outerHTML`, the title, the URL, localStorage and the export text for every fixture, so they are not vacuous.

Layout and accessibility

- Roving tabindex: one tab stop, arrows/Home/End/Page keys, jump-to-line moves the stop; both the unit and e2e tests assert real focus movement.
- `splitIndent` handles leading whitespace inside or outside token spans and blank lines.
- 1024 px breakpoint is used consistently by `useIsDesktop` and the CSS.
