# Council review: app vs spec (adversarial)

Reviewer scope: `src/`, `e2e/`, built `dist/` at commit 4009fff. Nothing under `src/ e2e/ scripts/ content/ verify/ plan/ docs/` was edited.
All reproductions are scripts in `.cache/council-app-spec/` (run against `npx vite preview` of a fresh `npm run build`).

Environment notes

- Port 4391 was already held by an unrelated week-old process (PID 23996, `node --import tsx server/scripts/app.mjs`, started 2026-11-02, not part of this repo). I did not touch it and used 4393 (preview) and 4394 (sub-path static server) instead. Both are stopped; 4393, 4394 and 4317 have no listener.
- `npm test`: 4 files, 207 tests, all pass (67 s).
- `npm run e2e`: 12 passed, 2 skipped by design (phone-only / desktop-only), 2.5 min, no flakes in one run. Side effect: the screenshot spec rewrote the tracked file `e2e/screenshots/desktop-questions-mcq-light.png` with different bytes (non-deterministic render), leaving the tree dirty. I restored it with `git checkout`.
- The e2e suite always mocks `./data/**` with `e2e/fixtures/data`; the real compiled `public/data` is never exercised by any test. I ran my own sweep on it (t8), which was clean.

## Findings, ranked

### 1. BLOCKER: a second tab silently wipes all progress made in the first (whole-map overwrite from a stale cache)

- Where: `src/progress/LocalStore.ts:21-37` (`read()` caches the map once per page load; `save()` writes that cached map back whole).
- Repro (`t2-progress.mjs`, part A; ran): one browser context, two tabs. Tab B is sitting on Browse. In tab A open `py-mid-017`, press `r`, bookmark, write a note. Storage: `{"py-mid-017": revealed +note +bm}`. In tab B open `ts-junior-003` (a mere visit). Storage is now `{"ts-junior-003": opened}`; the `py-mid-017` record is gone. Reload tab A: "Reveal review" is back, no verdict, note and bookmark lost.
- Why it matters: Browse rows are plain `<a>` links, so opening exercises in new tabs is a natural workflow; a phone PWA-style tab left open next to a new one does the same. Every visit writes (finding 2), so the loss needs no user action beyond navigating.
- Minimal fix: in `LocalStore.save`, re-read storage and merge before writing (`const fresh = sanitizeMap(JSON.parse(storage.get(key))).progress; this.cache = mergeProgress(fresh, { ...this.cache, [id]: p })`), and subscribe to the `storage` event to merge other tabs' writes into `state.ts`'s map. Needs the monotone merge from finding 2 to be safe.

### 2. BLOCKER: last-write-wins on whole records + `updatedAt` bumped on every visit = a mere visit elsewhere destroys reveal, answers, note and bookmark

- Where: `src/screens/Exercise.tsx:91` (`updateProgress(id, {})` on every open), `src/progress/state.ts:38` (always stamps `updatedAt`), `src/progress/merge.ts:13-29` (newer record wins whole), `src/progress/index.ts:19-45`, `src/screens/Settings.tsx:177` ("Nothing is deleted" is false).
- Repro 2a, copy/paste path (`t2-progress.mjs`, part B; ran): desktop answers Q1, reveals, bookmarks and writes a note on `py-mid-017` (`revealed +answers +note +bm`). Paste an export from a "phone" that only opened the snippet a minute later (`{"py-mid-017":{"status":"opened","updatedAt":<now+60s>}}`) and Import. Notice: "Read 1 record; 1 was newer than this device and has been merged." Storage: `{"py-mid-017": "opened"}`. The exercise shows "Reveal review" again, bookmark unpressed.
- Repro 2b, synced store, long-lived tab (`t5-artifact.mjs`, case d; ran with a fake `window.claude`): tab loads while the remote is empty; the other device then writes a revealed record with answers, note and bookmark; this tab opens the snippet. Remote doc afterwards: `{"status":"opened","updatedAt":...}`. The other device loses everything on its next load, because the remote record is newer.
- Repro 2c, pure function (`t6-unit.ts`; ran): `mergeProgress({x: revealed+answers+note+bookmark @10:00}, {x: opened @10:05})` returns `{x: opened @10:05}`. Clock skew: a phone 3 minutes slow that reveals after a desktop visit loses to the visit. Bookmark on A at 10:00 plus note on B at 10:01 keeps only the note.
- Also: a record with `updatedAt` in year 9999 passes `sanitizeEntry` (`validate.ts:16`) and wins every future merge; re-importing it turned a locally revealed snippet back to `opened` (t2, part C, "farFuture").
- Minimal fix (three small changes):
  1. Make the merge monotone in `merge.ts`: take the newer record as base, then `status = 'revealed'` if either side is revealed; `answers = { ...older.answers, ...newer.answers }`; `note = newer.note ?? older.note`; `bookmarked = newer.bookmarked ?? older.bookmarked`. For deletions to propagate, keep explicit `bookmarked: false` / `note: ''` instead of deleting the keys at `state.ts:40-41`.
  2. Do not treat a visit as a write: at `Exercise.tsx:91` create the record only if absent (or store a separate `visitedAt` that the merge ignores and `pickContinue` reads).
  3. Clamp `updatedAt` in `sanitizeEntry` to `min(parsed, Date.now())`.

### 3. MAJOR (spoiler): answer correctness is stored at lock-in and is shown on screen before reveal through Settings > Copy progress

- Where: `src/screens/Exercise.tsx:117-120` + `src/lib/questions.ts:51-58` (stores `correct` at lock time), `src/screens/Settings.tsx:26-35,147` (export text, displayed in a textarea when the clipboard is blocked, which is the normal case in a sandboxed artifact frame), `src/progress/validate.ts:46-48`.
- Repro (`t1-spoiler-store.mjs`; ran): open the clean trap fixture `node-senior-012` ("Is there a bug in how the retry delay is chosen ...?"), lock option 3, do not reveal. Go to Settings, press Copy progress with no clipboard available. The visible "Progress export text" box contains `"status": "opened" ... "q1": { "correct": true, "value": 2 }`. Locking each option in turn and reading `localStorage['crg.progress.v1']` gives `false, false, true`, so three lock/unlock cycles identify the right answer; on a "Is there a bug here?" question that is the snippet's kind. With a working clipboard the same JSON lands on the clipboard.
- The DOM itself stays clean (no correctness word, class or aria difference; verified per option).
- Minimal fix: do not compute correctness before reveal. In `onLock` store `{ correct: false, value }`; in `reveal()` (`Exercise.tsx:152-160`) rebuild every answer with `toAnswerRecord(q, value)`. `hasMissedQuestion`, `score` and `accuracyByTopic` already ignore unrevealed snippets, so nothing else changes. (Alternatively strip `correct` from unrevealed records in `serializeProgress` and recompute on reveal, but the first is simpler and also keeps it out of the synced store.)
- Test gap: the spoiler tests are strong on the DOM (they scan `documentElement.outerHTML`, title and URL, so a headline in a hidden attribute or a `pill-` class would fail them), but none looks at the export text or storage.

### 4. MAJOR: inside the artifact runtime the whole app is blocked on the remote progress load for up to 8 s, and a late runtime is never merged and then overwritten

- Where: `src/App.tsx:76` (nothing renders until `progressLoaded`), `src/progress/state.ts:13-26`, `src/progress/index.ts:19-29,62` (8 s race; the late result is discarded), `src/progress/ArtifactStore.ts:67-69`.
- Repro (`t5-artifact.mjs`; ran with a fake `window.claude`):
  - a. `use()` never answers: "Loading the library…" for 8.9 s before Home is usable.
  - b. `use()` resolves `null` after 10 s (capability not granted, the documented worst case): 8.6 s.
  - c0. Healthy runtime (200 ms): 0.7 s, remote reveal merged into local. Fine.
  - c. Runtime answers at 9 s with a remote doc holding reveal + answers + note + bookmark: Home appears at 8.6 s with local data only; 2.5 s later the remote data is still not merged (it never is for this page load). The learner opens the snippet: "Reveal review" is shown, and the remote doc is overwritten with `{"status":"opened"}`. The other device's work is gone.
- Minimal fix: `initProgress` should load the LocalStore first, set `loaded = true` and render, then merge the remote map whenever it arrives (no timeout needed; `map = mergeProgress(map, remoteMap)` + write-backs + `emit()`). Combined with the monotone merge of finding 2 a late remote can no longer be clobbered.

### 5. MAJOR: notes are saved only on `blur`, so they are lost on reload and on tab switch

- Where: `src/components/Reveal.tsx:93-98`; unmount path `src/screens/Exercise.tsx:378`.
- Repro (`t4-misc.mjs D`; ran): desktop: reveal, type "typed but never blurred" in "Your note", reload: the field is `""`. Phone: type a note, activate the Code tab and come back without a focus change (iOS Safari does not focus buttons on tap; keyboard/AT activation likewise): `""`; the RevealPanel unmounted with the unsaved text and React fires no blur on unmount.
- Minimal fix: save on change (debounced ~400 ms) and flush in an unmount cleanup and on `pagehide`/`visibilitychange`.

### 6. MAJOR: importing or first-syncing a full library is quadratic and freezes the page

- Where: `src/progress/state.ts:53-56` and `src/progress/index.ts:31-34` call `save` once per record; `src/progress/LocalStore.ts:24` re-serialises the whole map on each call.
- Repro (`t3-import-perf.mjs`; ran, desktop CPU, no throttle): Import of 200 records blocks 135 ms; 800 records (191 KB) 1.6 s; 2000 records 9.5 s. A 6000-record paste (cut to 5000 by `MAX_ENTRIES`) froze the page for more than 30 s (Playwright click timed out, t2 part C). 800 is exactly the planned library size, and a phone is several times slower.
- Minimal fix: add an optional `saveMany(map)` to the store (one `setItem`), or have `LocalStore.save` coalesce writes in a microtask.

### 7. MAJOR: no error boundary; a snippet file with the wrong shape blanks the whole app

- Where: `src/main.tsx:14-18` (no boundary), `src/lib/data.ts:36-46` (no shape check on `s/<id>.json`).
- Repro (`t4-misc.mjs E`; ran): serve `{"id":"ts-junior-003"}` for `data/s/ts-junior-003.json`, open `#/s/ts-junior-003`: `#root` has 0 children, body text empty, page error `TypeError: Cannot read properties of undefined (reading 'html')`. An "opened" record was written before the crash. There is no way back except editing the URL.
- Non-JSON responses (SPA-fallback hosts answering 200 text/html), 404 and 503 are handled correctly with a retry card (verified).
- Minimal fix: validate the minimum shape in `loadSnippet` (`code.html` array, `questions`, `review`, `writeup` arrays) and reject, which reuses the existing error card; add one top-level error boundary with a "Go home" link.

### 8. MINOR/MAJOR on phones: Browse renders all 800 rows; search is not instant on a slow device

- Where: `src/screens/Browse.tsx:118-148` (no windowing or cap).
- Repro (`t7-perf-host.mjs`; ran with a synthetic 800-entry index and 780 progress records): desktop: Browse load 1.2 s, keystrokes 16-150 ms, fine. Phone viewport with 4x CPU throttle: Browse load 5.2 s, first keystroke 1.2 s, later keystrokes 110-960 ms (worst when the result set grows back), 8.4k DOM nodes. Exercise open 3.5 s, bookmark toggle 109 ms, Home 0.6 s.
- No O(n²) in filter/search/neighbours/pickNext themselves (the cost is row rendering). The only quadratic path is finding 6.
- Minimal fix: render the first ~100 rows with a "Show more" button, or `content-visibility: auto; contain-intrinsic-size` on `.rows > li`, plus `useDeferredValue(query)`.

### 9. MINOR: ArtifactStore drops a queued write after a transient failure and has no retry

- Where: `src/progress/ArtifactStore.ts:91-101` (`break` leaves the newer value in `pending`; nothing re-triggers the loop).
- Repro (`t6-unit.ts`; ran): save v1 (fails with `unavailable`) while v2 is queued for the same doc: only v1 was attempted, remote stays empty, v2 is never written until another save for the same snippet or the next page load. A `set()` that never settles blocks every later write to that doc for the page load (`writing` is never cleared). A terminal code disables the store with no signal to the UI.
- Verified fine: a burst of 3 saves collapses to 1 write, never more than one in-flight write per doc, no unhandled rejections anywhere (process-level listener and page `pageerror` both empty).
- Minimal fix: on a transient error put `next` back if `pending` has no newer value and retry once after a short backoff; wrap `set` in a timeout.

### 10. MINOR: reveal remounts the original code view, dropping the learner's highlighted lines and scroll position

- Where: `src/screens/Exercise.tsx:316-381` (the same `code` element is rendered under three different parents).
- Repro (`t4-misc.mjs F`; ran): on the 218-line fixture highlight line 150 and scroll to 1500 px, press `r`: `aria-pressed` on line 150 is `false`, `scrollTop` is 0. On a phone every Code/Review tab switch does the same.
- The content itself is untouched (see "Checked and correct").
- Minimal fix: keep one persistent `<div className="ex-code">` and change only the surrounding layout class; on phone hide rather than unmount the Code tab.

### 11. MINOR: storage-full is reported as "saved"

- Where: `src/lib/storage.ts:42-50` (set errors swallowed, `persistent` stays true), `src/screens/Settings.tsx:22,136-138`.
- Repro (`t4-misc.mjs I`; ran): make `setItem('crg.progress.v1', …)` throw `QuotaExceededError`; reveal a snippet; Settings says "Progress for 1 snippet is saved on this device." Nothing was written.
- Fix: flip `native = null` (or a `failed` flag) when `setItem` throws and surface it through `persistent`.

### 12. MINOR: paste accepts unknown ids and `constructor`

- Where: `src/progress/validate.ts:6,38-39`; `Settings.tsx:23`.
- Repro (t2 part C; ran): pasting `zz-not-a-snippet` and `constructor` records is accepted; storage keys become `py-mid-017, constructor, zz-not-a-snippet, ts-junior-003` and Settings says "Progress for 4 snippets". They are re-exported and would be written to the synced store. No prototype pollution (`({}).status` stays undefined; `__proto__` is rejected as an id and harmless inside `answers`).
- Fix: build `ProgressMap` objects with `Object.create(null)` or filter imports against the loaded index; count only ids present in the index.

### 13. MINOR: reveal counts an unlocked, half-entered draft as a missed answer

- Where: `src/screens/Exercise.tsx:154-159`.
- Repro (`t4-misc.mjs G`; ran): on `ts-junior-003` Q2 (multi, two correct) tick one box, do not lock, press `r`: verdict "0 of 1 correct, 1 skipped", Q2 pill "Missed". It then feeds topic accuracy and the "Missed a question" filter. `r` is a single key with no undo.
- Fix: only locked answers count, or count unlocked drafts for mcq/line only.

### 14. MINOR: a leftover search query silently disables Previous/Next and j/k on the exercise screen

- Where: `src/screens/Exercise.tsx:105` (the session search query is part of the list).
- Repro (t4 G; ran): type a query with no matches in Browse, open any exercise by link or URL: both arrows disabled, j/k dead, nothing on screen says why.
- Fix: ignore the query when the current snippet is not in the filtered list, or show the active query in the header.

### 15. MINOR: `Shift+R` / Caps Lock does nothing

- Where: `src/lib/hooks.ts:50` (exact `e.key` match). Repro: t4 G, `shiftR_capsLock.verdict = 0`. Fix: look up `e.key.toLowerCase()` when `e.key.length === 1`.

### 16. MINOR: the context line renders Markdown backticks literally

- Where: `src/screens/Exercise.tsx:296` renders `snippet.context` as text; real data (`ts-mid-001`, `react-mid-006`) contains `` `shouldNotify` `` etc. Either compile `context` to inline HTML or forbid Markdown in it in the validator.

### Observations (not app defects, pass to the plan/content council)

- Line questions: selecting every line is always "Correct" (t4 H: lines 1-49 selected on `node-mid-005` Q2, pill "Correct"). This follows the spec's rule ("any line in the accepted range") but makes line questions trivially gameable and inflates topic accuracy. A cap (for example at most 3 lines, or at most the accepted range + 2) would close it.
- Statistical kind leak through the visible length: in `plan/slots.yaml` only 28 of 192 long slots are bugs (15%, vs 36% overall), and 45% of short slots are bugs. The app shows "N lines" as the spec requires, so a learner will learn "long means not a bug". Rebalance in the plan.
- `#/browse?x=1` is a not-found page (query strings in the hash are not tolerated). Harmless.

## Checked and found correct

Spoilers (DOM, attributes, title, URL, console)

- Pre-reveal sweep on the real compiled data (4 gold snippets, both widths, questions closed and each question open; `t8-real.mjs`): no headline, tag, smell, refactoring, bug class, review text, write-up text, question explanation, kind word, `pill-`/thread/verdict class or `data-crg-improved` in `outerHTML`, title or URL. Builder's fixture sweep covers the same on 7 fixtures.
- Search: only titles match for unrevealed snippets; with 390 of 780 records revealed, searching a word present in every headline returned exactly "390 of 800 snippets", so neither results nor the count leak. Headline/tag probes for unrevealed snippets return 0 rows.
- Status filter "Missed a question", topic accuracy and Browse headline are gated on `status === 'revealed'` (`library.ts:20,39,133`, `Browse.tsx:131`). Kind pill only with "show kind" or practice mode + revealed. Topic/kind filters are neither rendered nor applied with practice mode off, even if stale values sit in prefs (`library.ts:30`, `Browse.tsx:45,94`, `Home.tsx:20`).
- Next-exercise picker: seeded FNV shuffle over unread ids; uses kind/topic only in practice mode. Home counts and meters are by track/language only. Document title uses the neutral title. No `console.*` in `src/`.
- Lock-in feedback in the DOM is identical for right and wrong answers (same label, same check icon, no class/aria difference).
- Plan order does not leak: kind/topic sequences by id are irregular in the cells sampled; questions-vs-kind is near-uniform (56-65%).

Original code view

- `.code-body` innerHTML of the original is byte-identical before reveal, after reveal, and after toggling every thread, "Comments only" and the Write-up tab; no thread, pill or mark class inside the original region (t4 F). Comments render only in `AnnotatedCode`.

Answer flow

- mcq exact, multi exact set, line any-in-range, short self-graded after reveal with "I had it / I missed it" (code + unit tests + t4). Locked answers survive reload; "Change answer" unlocks without feedback.
- Phone: with the question sheet open on a 218-line snippet the last line stays tappable above the sheet (line bottom 501 px, sheet top 530 px).

Routing and data

- Unknown id, unknown route, bad percent-encoding, wrong case, `..%2F` traversal attempt: calm not-found pages, no fetch for invalid ids. `#s/<id>`, trailing slashes and bare `#` work.
- index.json 503 then retry works; snippet 404 / HTML-for-JSON shows the retry card, creates no "opened" record, and retry works once the file exists.
- `k` on the first and `j` on the last item are no-ops with disabled buttons; Next exercise with nothing unread disables the Home button with an explanatory line and shows "Back to browse" on the exercise.

Hosting

- Built `index.html` uses `./assets/...`; data via `./data`. Served from `/some/deep/path/` with no mocks: every request stays under the prefix; hosts contacted are the app and Google Fonts only; no service worker registration; no dialogs or popups; no page errors (t7).
- `localStorage` getter throwing `SecurityError`: full flow works, Settings shows the "storage is blocked" notice, no page errors (t4 I + builder's sandboxed-iframe e2e).

Keyboard

- `r`, `q`, `j`, `k`, `/` work; none fire while typing in the jump box, search box or with Ctrl held; `/` from an exercise navigates to Browse and focuses search; `q` moves focus to the panel heading; Escape closes and returns focus to the Questions button (t4 G).

Paste validation

- Malformed JSON, arrays, wrong shapes, invalid dates: clear inline errors, nothing imported, no exceptions; `__proto__` keys cause no pollution (t2 C, t6).

## Acceptance criteria (app-related), one by one

| Criterion | Verdict | Evidence |
| --- | --- | --- |
| 300 (800 per A1) snippets compiled, matrix, harnesses, validator, dedupe, reviewer scores | Not evaluable here | Only 4 gold snippets are compiled in `public/data`; content pipeline is out of this review's scope |
| Before reveal, nothing on screen hints at kind, topic or issue | FAIL (narrow) | DOM/title/URL clean on fixtures and real data; but answer correctness is on screen via Settings > Copy progress before reveal (finding 3). Length-kind correlation noted for the plan |
| Review comments only on the annotated copy | PASS | Original innerHTML identical through reveal and all review interactions |
| Phone 390 px: readable with wrap, reveal reachable, no page-level horizontal scroll | PASS | Builder e2e (phone project) + t8 on real data: no overflow after reveal |
| Desktop: two-pane reveal, keyboard shortcuts | PASS | Builder e2e + t4 G; nits in findings 14, 15 |
| Light and dark pass AA | PASS per builder's `contrast.test.ts` | Not independently re-measured |
| Progress persists across reloads and moves between phone and desktop | FAIL | Single-tab reload persists; two tabs wipe it (1); copy/paste and the synced store can un-reveal and drop notes/bookmarks/answers (2, 4); notes need a blur (5) |
| Playwright smoke passes at 390 and 1280 | PASS | 12 passed, 2 skipped by design; fixtures only; rewrites a tracked screenshot |

## Scratch files

`.cache/council-app-spec/`: `lib.mjs`, `t1-spoiler-store.mjs`, `t2-progress.mjs`, `t3-import-perf.mjs`, `t4-misc.mjs`, `t5-artifact.mjs`, `t6-unit.ts`, `t7-perf-host.mjs`, `t8-real.mjs`. To rerun: `npm run build && npx vite preview --host 127.0.0.1 --port 4393 --strictPort`, then `node .cache/council-app-spec/<script>` (`npx tsx` for t6).
