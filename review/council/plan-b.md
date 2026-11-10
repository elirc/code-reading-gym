# Council review B: react + node slots (400)

Reviewer share: `react-*` (200) and `node-*` (200) in `plan/slots.yaml`. Counts, caps and exact duplicates were not re-checked (`npm run plan:check` owns them).

**Verdicts: 343 ok, 42 fix, 15 replace.** Slots not listed below are ok.

Probes live in `.cache/council-plan-b/` (`p1.tsx` tsc strict, `p2.mjs` Express 5, `p3.mjs` jsdom, `p4.test.tsx` React 18 in vitest+jsdom, plus inline `node -e` checks). Environment: Node 22.16, TypeScript 5.9 strict, React 18.3, Express 5.3, jsdom 29, vitest 5.

## What was run, and what it showed

| Probe | Result |
| --- | --- |
| `if (validate(s))`, `ok ? a : b`, `ok && x` on a `Promise<boolean>` under `tsc --strict` | Rejected: TS2801 "This condition will always return true since this 'Promise<boolean>' is always defined". Only the negated forms `if (!ok) return` / `if (!validate(s)) return` compile. |
| `onClick={removeJob(job.id)}` where `removeJob` returns void (statement body or `setJobs(...)` arrow) | Rejected: TS2322 "Type 'void' is not assignable to type 'MouseEventHandler…'". |
| `29.99 * 100` | `2999` exactly. The value claimed in node-mid-070 is false. `19.99 * 100 = 1998.9999999999998`, `4.35 * 100 = 434.99999999999994`, `1.15 * 100 = 114.99999999999999`. |
| Express 5 `GET /assets/:name` + `path.join(dir, req.params.name)` | `/assets/..%2Fsecret.txt` and `%2e%2e%2f` return the file outside the directory (200). A literal `/assets/../secret.txt` is normalised by the client and returns 404. `?name=../plan.pdf` with an `endsWith('.pdf')` check escapes (200). |
| Express 5 path syntax | `app.get('/files/*')` throws at registration ("Missing parameter name"). `'/files/*name'` gives `req.params.name` as an **array** (`["a","b"]`). |
| Express 5 async handler that throws | Forwarded to the error middleware (500 handled). No unhandled rejection. No slot in this share depends on the Express 4 behaviour. |
| Express 5 `req.query = …` | Throws: "Cannot set property query of #<IncomingMessage> which has only a getter". |
| `process.env.TZ = 'America/New_York'` at runtime on this Windows box, then 09:00 + 24 h across 2026-03-08 | Gives 10:00 EDT. node-mid-022 is demonstrable as briefed. |
| jsdom 29 | Missing: `URL.createObjectURL`, `IntersectionObserver`, `ResizeObserver`, `matchMedia`, `navigator.geolocation`, `navigator.clipboard`, `DataTransfer`, `scrollIntoView`, `scrollTo`. `clientHeight` is 0. `location.assign` / `location.href =` log "Not implemented: navigation" and do nothing; `location.assign` is non-configurable, so it cannot be spied. `scrollTop` is settable. |
| `await Promise.all([reject, resolve]); commit()` | The commit line is never reached. node-senior-037 as worded does not produce its bug. |
| `handlers['constructor'](payload)` on a plain object, Map delete during `for…of`, second `for await` over a spent generator, `((x % 360) + 360) % 360` | All behave as the briefs (or my replacements) claim. |
| React 18: guard that redirects from `useEffect` | Protected children render once before the redirect (used for the react-mid-031 replacement). |
| React 18: two `setState` calls after an `await` | One render (used for the react-mid-065 replacement). |
| `scripts/verify.ts` classification | A bug harness whose original also emits an unhandled rejection still counts as reproduced, provided one test fails. Unhandled-rejection slots are therefore workable. |

## Findings

### React

| id | verdict | problem | evidence | proposed change |
| --- | --- | --- | --- | --- |
| react-junior-005 | fix | "Tests the returned promise for truthiness" does not compile in the natural form. | TS2801 on `if (validate(s))`, `if (ok)`, ternary and `&&`. | Brief: "Save handler does `const ok = validate(values); if (!ok) return;` without await, so the early return never fires and invalid settings are always saved." Tell the writer the positive form fails tsc. |
| react-junior-018 | fix | `Extract Function` does not cure index keys. | Nothing is extracted; the cure is a stable identity. | Refactoring `Replace Primitive with Object`; brief states messages are bare strings, and the fix mints `{ id, text }` at append and keys by id. |
| react-junior-019 | fix | Clean trap whose ref is "refreshed each render"; writing a ref during render is itself a reviewable problem. | React docs: do not write `ref.current` during render. | Brief: the ref is updated in an effect with no deps (or a layout effect), never in the render body. Level note: this is a mid-level concept sitting in junior. |
| react-junior-024 | fix | Harness note only. | jsdom has no `navigator.geolocation`. | Brief: the hook takes the geolocation source as an argument (defaulting to `navigator.geolocation`) so the test passes a stub. |
| react-junior-028 | replace | Would not compile; also mislabelled (not reference-vs-value). | TS2322 on `onClick={removeJob(job.id)}` for both function shapes. | primary `reference-vs-value`, same domain: "Job list keeps the selected job objects in state and checks `selected.includes(job)`; after the next poll returns fresh objects every checkbox clears, although the same ids are selected." Verified: `includes` is false across refetched objects. |
| react-junior-033 | fix | `Temporary Field` is a weak label for `this.timerId` (the standard class idiom), and "long" is a stretch for a session timer. | 121+ lines needs more than a timer. | Brief adds real structure: warning countdown, extend-session and logout paths, with `this.timerId`, `this.warningId` and `this.lastActivity` set in some lifecycle paths only. |
| react-junior-039 | replace | Near-duplicate of react-junior-021: both nest four deep over loading/error/… to pick a view. | Same scenario and cure, ternary vs if/else. | Keep Deep Nesting, cms-content: "Publish click handler nests its checks for unsaved changes, validation, permission, schedule date and confirmation five levels deep before calling the API." Refactoring: Replace Nested Conditional with Guard Clauses. |
| react-junior-042 | fix | Same loose pairing as 018, and fetched notifications would have ids, making the "refactoring" a one-token change. | — | Brief: the API returns an array of message strings with no id; refactoring `Replace Primitive with Object` (ids assigned when the list is loaded). |
| react-junior-049 | fix | Fourth pagination arithmetic bug in React (001, 032, 049, mid-072); pagination becomes a tell. | See set-level notes. | Same class, reporting: "'Last 7 days' report panel takes `data.slice(data.length - 6)`, showing six days under a seven-day heading." |
| react-junior-055 | fix | "Long" (121–300 lines) for a greeting test helper is padding. | — | Brief: a test-utilities module for the chat header (render helper, fixture builders, several expectations) in which the greeting expectation depends on the real clock. |
| react-junior-059 | fix | Commented-out code is Dead Code, not Comments as Deodorant; `Inline Function` does not remove dead code. | Fowler's cure is Remove Dead Code, absent from the list. | Primary `[Dead Code]` only. Refactoring: add "Remove Dead Code" by amendment (see set-level); until then keep Inline Function. |
| react-junior-061 | replace | Near-duplicate of react-junior-002 (bare thresholds choosing colours in a tile). | Same guise, same cure, same cell. | Magic Literals, iot-telemetry: "Sensor polling hook with bare 5000, 3, 1.5 and 86400000 standing for the interval, retry count, backoff factor and stale cut-off." |
| react-junior-064 | fix | Not observable as worded. | jsdom navigation is not implemented and `location.assign` cannot be spied. | Brief: the handler calls an injected `navigate(url)` / `onOpen(url)` prop. |
| react-mid-029 | replace | Near-duplicate of react-mid-018 (and react-senior-014): user props threaded through layout layers. | Same scenario, mechanism, length, cell. | primary `[Duplicated Code]`, refactoring `Extract Custom Hook`, auth-sessions: "Login, signup and reset-password forms each carry the same pending, error and submit state plus a session-expiry redirect effect, copied with small drift." Mid has no Duplicated Code slot today. |
| react-mid-031 | replace | A role check inside a client-side action is not authorization; the fix would teach a false lesson. | Any caller can hit the API directly; only the server can enforce. | Same class and domain: "RequireRole guard redirects non-editors from an effect, so the protected editor page still renders once and fires its data request first." Verified in React 18: children render before the redirect. Write-up must say the server check is the real control. |
| react-mid-037 | replace | Near-duplicate of react-senior-002 (optimistic update, nothing restored in onError). Also, no React slot covers a missing effect cleanup. | — | primary `resource-leak` (errors), notifications: "Notification bell's effect subscribes to the push channel whenever the unread count changes and never unsubscribes, so each notification adds a listener and the badge double-counts." Observable by listener count on a stub emitter. |
| react-mid-051 | replace | Near-duplicate of react-junior-051 (error message, manual retry, last good data kept). No clean error boundary exists, though three bugs target boundaries. | — | errors/clean, iot-telemetry: "Per-widget error boundary class with a fallback, a Try again button that resets it and a reset when the device id changes, wrapping each dashboard widget separately." A class that is correct modern React also weakens the "class means smell" tell. |
| react-mid-065 | replace | Same trap as react-mid-008 (inline handlers without memo are fine). | Same lesson twice in one cell. | performance/clean trap, job-queues: "Retry handler awaits the request and then calls setStatus and setAttempts back to back; looks like two renders per retry, but React 18 batches updates after an await too." Verified: one render. |
| react-mid-072 | fix | "Infinite scroll" invites IntersectionObserver or scroll measurement. | Neither exists in jsdom. | Brief: paging is triggered by a "Load older" button (or an injected `onReachEnd`); the bug stays `offset = messages.length + 1`. |
| react-senior-012 | fix | Same mechanism as react-mid-045 (expensive work in the render body). | — | Senior version: "Dashboard wraps its percentile aggregation in useMemo, but depends on an events array that a selector rebuilds with filter() each render, so the memo never hits and every keystroke recomputes." |
| react-senior-017 | fix | Harness note. | `URL.createObjectURL` is undefined in jsdom. | Brief: object URLs are created through an injected factory, or the harness defines both functions on `URL`. |
| react-senior-019 | fix | Needs a router the allowed packages lack; client guard is not the control. | No react-router installed. | Brief: workspace id arrives as a prop; write-up states the API must enforce and this bug is what the UI shows. |
| react-senior-024 | fix | A hand-rolled sanitizer in a "clean" snippet is something a senior blocks on; DOMPurify is not installed. | Allowed-package list. | Brief: sanitizer imported from a local `./sanitizeHtml` wrapper (stubbed in the harness); the test asserts every render path passes through it. |
| react-senior-032 | replace | Near-duplicate of react-senior-003 (render-prop slots, adapters and plugins with one user). | Same guise, same cell. | Speculative Generality, user-settings: "createSettingsResource factory takes options for pagination strategy, cache policy, optimistic mode and a transform pipeline, and is instantiated once with every default." |
| react-senior-033 | fix | Performance bug needs a stated observable. | No timing in a deterministic test. | Brief adds: "rows expose a counted accessor so the test bounds lookups at O(n)". |
| react-senior-034 | fix | Drag-and-drop cannot run in jsdom. | `DataTransfer` undefined. | Brief: moves are driven by pointer/keyboard handlers or an injected DnD adapter; same note for the "drag" logic in react-senior-023. |
| react-senior-041 | fix | Same navigation problem as junior-064. | jsdom probe. | Brief: `returnTo` is passed to an injected `navigate`. |
| react-senior-043 | fix | Virtual list correctness depends on layout. | jsdom `clientHeight` is 0. | Brief: fixed `rowHeight` and `viewportHeight` props, index range computed from `scrollTop` only. |

Tight but workable (no change required, tell the writer): react-mid-002 and react-senior-001 are short slots carrying three computations or a store plus bus plus consumers.

### Node

| id | verdict | problem | evidence | proposed change |
| --- | --- | --- | --- | --- |
| node-junior-007 | fix | "`../` segments escape" only works encoded; Express 5 wildcards break the obvious alternative. | Probe: `..%2F` returns the secret, literal `../` returns 404, `/*` throws, `*name` yields an array. | Brief: route is `/assets/:name`; the harness uses `..%2F`. Tell the writer not to use a wildcard route. |
| node-junior-009 | fix | `Extract Function` does not cure a per-request sync read. | Cure is loading once at startup. | Refactoring `Split Phase` (load phase, then request phase). |
| node-junior-032 | replace | Third "N routes repeat the same preamble" (with node-junior-016 and node-mid-074). | Same scenario and cure. | Duplicated Code, auth-sessions: "Session cookies, password-reset links and email-verification links each re-implement the same random-bytes, hash, expiry-stamp and store sequence in their own service function." |
| node-junior-044 | fix | Same loose pairing as 009. | — | Refactoring `Encapsulate Variable` (settings file behind async load/save functions). |
| node-junior-051 | fix | Flavor swap partner for 075. | — | flavor `ts` (the Map lesson is unchanged). |
| node-junior-054 | fix | `Inline Function` does not remove dead code. | — | As react-junior-059: add "Remove Dead Code" by amendment. |
| node-junior-055 | replace | Second negated-middleware one-liner in the cell (with 015), and the everyday "forgot `return` after responding" bug appears nowhere in Node. | — | "Session middleware answers 401 for a missing session but does not return, so next() still runs the protected handler and a second response is attempted." Needs a planner-added class (e.g. `missing-return-after-response`, logic). If no class is added, keep the slot as is. |
| node-junior-059 | replace | Same guise as node-junior-004 (vague numbered exports, single-letter params); 049 and node-mid-032 repeat it again. | — | Mysterious Name as a misleading name: "Flag module's getFlag() also inserts a default row when the flag is missing, and validateFlags() returns the filtered list, not a boolean." Refactoring Rename. |
| node-junior-068 | fix | `Replace Conditional with Lookup Table` does not cure stringly-typed state. | — | Refactoring `Replace Primitive with Object` (one JobState type parsed at the boundary). |
| node-junior-070 | fix | Brief is self-contradictory. | A `let total` declared in the loop body is out of scope at the print; with an outer shadowed `total` the sum prints 0, not "the last reading". | Brief: "Reading loop re-declares `let total = 0` inside the for body, shadowing the outer total, so the printed sum is always 0." |
| node-junior-075 | fix | "JSDoc types on every function" in a TypeScript file is redundant and a reviewer would flag it. | Flavor is `ts`. | flavor `js` (swap with 051), keeping the split. |
| node-mid-002 | fix | Performance bug needs a stated observable. | — | Brief adds: "the test schedules a setImmediate before calling the handler and checks it ran before the response was sent". |
| node-mid-036 | fix | Same guise as node-mid-025: `f(x, true, false)`. | — | "exportData(rows, asStream) returns a string when the flag is false and a Readable when it is true, so every caller branches on what it got back." |
| node-mid-040 | replace | Weak trap: clearing a timer in `finally` is the standard pattern and looks wrong to nobody. | — | logic/clean trap, geolocation: "Longitude normaliser computes ((lng % 360) + 360) % 360; looks like a redundant double modulo, but % keeps the sign of the dividend and negative longitudes need it." Verified: -190 gives 170. |
| node-mid-048 | fix | Writer hazard in a clean slot. | Express 5 `req.query` is getter-only; assigning parsed values back throws. | Brief: validated values go on `res.locals` or a typed request property, never back onto `req.query`. |
| node-mid-058 | fix | Whole-file-in-memory has no observable as worded. | Memory use cannot be asserted deterministically. | Brief: the log is opened through an injected `openLog()`; the test counts bytes consumed after the hundredth match. |
| node-mid-061 | fix | A leaked descriptor cannot be asserted portably. | Open-handle deletion fails on Windows only. | Brief: stream comes from an injected factory; the test asserts it was closed or destroyed. |
| node-mid-065 | replace | Near-duplicate of node-mid-006 (`.pipe()` chain through gzip with no error listeners). | Same mechanism, same cell. | Same smell, different mechanism: "CSV import Transform catches a row parse failure and calls callback() with nothing, so bad rows vanish and the pipeline reports success." |
| node-mid-070 | fix | The number in the brief is false. | `29.99 * 100 === 2999`. | Use 19.99, which gives 1998.9999999999998. |
| node-senior-012 | fix | Ack-after-send is the correct at-least-once design; the brief frames it as the defect, and a writer may "fix" it by acking first, which loses messages. | — | Brief: "Notification worker sends without a dedupe key; a crash between send and ack redelivers the job and the user gets the message twice." Fix records an idempotency key. |
| node-senior-014 | fix | Same mechanism as node-mid-028, and mid-level for a senior slot. | — | Brief: the per-team queries hide behind an innocent `serializeTeam(team)` called inside `Promise.all(teams.map(...))`, so finding it means crossing a module boundary. |
| node-senior-016 | fix | Three idempotency-flavoured clean slots in one cell (015, 016, 030). | — | Drop "and an idempotent replay"; cover a clock-boundary case instead. |
| node-senior-022 | fix | `Move Function` alone leaves callers branching on `transport.name`. | — | Refactorings `Move Function` (push attachments and templates down to the transports that support them) plus `Replace Conditional with Polymorphism`. |
| node-senior-024 | fix | Same observability gap as mid-058. | — | Brief: the test asserts the response received a stream, with the file opened through an injected reader. |
| node-senior-028 | fix | A smell slot that contains a real bug. | "roomId and userId are swapped at two call sites" is a defect; a characterization test would pin it. | Brief: "…as plain strings, so a call that swaps roomId and userId would still type-check." No actual swap. |
| node-senior-037 | fix | Mechanism does not produce the bug. | `await Promise.all` rejects, so the commit after it never runs (probe). | Brief: "Each message's handler commits its own offset when it finishes, so a later success commits past an earlier message that failed." |
| node-senior-039 | replace | Near-duplicate of node-senior-025 (plugin registry and adapters with one implementation), which also mirrors react-senior-003/032. | — | Speculative Generality, notifications: "sendNotification threads priority, locale-chain, batching-window and dedupe-strategy options through four layers, though every caller passes an empty object." |
| node-senior-040 | fix | "Unsafe deserialization" is a loose label for dispatch on an untrusted key. | — | Brief: "Job runner revives jobs parsed from queue JSON with handlers[job.type](job.payload) on a plain object…", so the write-up can honestly frame it as trusting deserialised input. |
| node-senior-050 | fix | "Resolved host" needs DNS (network); validate-then-fetch also has a rebinding gap a senior would block on in a clean slot. | No network allowed. | Brief: exact-hostname allowlist from `new URL()`, https only, no DNS lookup. |

## Smell/refactoring pairings (best name from the spec list)

| Smell | Slots | Planned | Best from the list |
| --- | --- | --- | --- |
| list keys from index | react-junior-018, 042 | Extract Function | Replace Primitive with Object, with rows that lack an id |
| sync fs calls in request paths | node-junior-009 | Extract Function | Split Phase |
| sync fs calls in request paths | node-junior-044 | Extract Function | Encapsulate Variable |
| callback and promise mixing | node-junior-053 | Extract Function | Keep: three hand-rolled wrappers collapse into one helper |
| callback and promise mixing | node-mid-001, 056 | Extract Function | Nothing fits; Extract Function (one adapter at the boundary) is the least bad |
| Refused Bequest | node-senior-022 | Move Function | Move Function + Replace Conditional with Polymorphism |
| Refused Bequest | react-senior-023 | Extract Custom Hook + Move Function | Keep |
| stringly-typed state | node-junior-068 | Replace Conditional with Lookup Table | Replace Primitive with Object |
| Dead Code | react-junior-059, node-junior-054, node-senior-025 | Inline Function | Nothing fits |
| swallowed errors in streams | node-mid-006, 065 | Extract Function | Nothing fits (cure is `stream.pipeline`) |
| useState used for refs | react-mid-015, 028 | Extract Custom Hook | Keep, if the improved version is a `useInterval` / debounce hook holding a ref |
| prop drilling | react-mid-018, react-senior-014 | Move Function | Keep; loose but defensible |

Four smells have no honest cure in the 22 names. An amendment adding **Remove Dead Code**, **Replace Callback with Promise**, **Replace Pipe with Pipeline** and **Replace Index Key with Stable Key** would remove every forced pairing above.

## Near-duplicate pairs

Hard (acted on above): react-junior-002/061, react-junior-021/039, react-mid-018/029, react-mid-008/065, react-mid-037/react-senior-002, react-mid-045/react-senior-012, react-junior-051/react-mid-051, react-senior-003/032, node-junior-004/059, node-junior-016/032 (+ node-mid-074), node-mid-006/065, node-mid-025/036, node-mid-028/node-senior-014, node-senior-025/039.

Soft, within a language (same family, guise only partly different; acceptable if writers are told to diverge):
- react-junior-029/056 (mutually exclusive kind booleans), react-junior-036/065 and react-junior-020/react-mid-036 (numbered and single-letter names), react-mid-022/052 (positional booleans on a hook), react-junior-022/react-mid-049 (naive transform then inject HTML), react-junior-024/react-mid-042 (one sentinel for loading and failure), react-senior-009/048 (a new variant touches five places), react-junior-007/046 (one long component).
- node-junior-049/node-mid-032 (same naming guise as 004), node-junior-018/027 (validation nested in a handler), node-junior-002/026 (one long CLI pipeline function), node-junior-015/055, node-junior-073/node-mid-024 (reply, then fire-and-forget), node-mid-011/059, node-mid-046/057, node-senior-013/042, node-senior-016/030.

Across react and node:
- react-mid-019 / node-junior-040: default `sort()` on numbers.
- react-mid-042 / node-junior-041: failure reported as "not found".
- react-mid-030 / node-junior-073 / node-mid-024: success reported before an un-awaited call settles.
- react-junior-034 / node-junior-003: the `0.1 + 0.2` example.
- react-senior-041 / node-senior-008: `returnTo` checked with `includes` / `startsWith`.
- react-senior-017 / node-senior-047: module-level Map cache that never evicts.
- react-senior-031 / node-senior-011: wrapper of a wrapper adding nothing.
- react-senior-003, 032 / node-senior-025, 039: plugin and adapter machinery with one user.
- react-senior-009, 048 / node-senior-013, 042: shotgun surgery as "adding X touches five places".
- Pagination arithmetic: react-junior-001, 032, 049, react-mid-072, node-junior-006, node-mid-026, 055.
- Vague-name guise: react-junior-020, 036, 065, react-mid-036, node-junior-004, 049, 059, node-mid-032.

## Set-level notes

1. **Length predicts kind.** Bug/smell/clean among long slots: react junior 2/7/9, react mid 2/10/6, react senior 0/7/5, node junior 2/8/8, node mid 5/9/4, node senior 2/6/4. A learner who sees a long snippet can rule out "bug" about 90% of the time; react senior short slots are 10 bugs of 16. Swap lengths between a few bugs and smells or cleans per cell so each cell has 4–5 long bugs (counts per bucket stay the same). Finding one defect in 150 lines is also the most realistic review task. Candidates to lengthen: react-senior-020, 050, 036; react-mid-060-style multi-request forms; node-junior-001, 048; node-senior-006, 037, 041.
2. **026+ is weaker than 001–025.** Almost every hard or soft duplicate pairs a 001–025 slot with a 026+ slot: the expansion re-skinned earlier slots. Junior 026+ also leans on one-token bugs (react-junior-037, 067; node-junior-052, 055, 070). The 14 replacements above target these.
3. **Class components are always smells** (8 legacy slots, no class anywhere else). The spec asks for the legacy slots, so the tell is inherent; the react-mid-051 replacement (a correct error boundary class) is the cheap counterweight.
4. **Node JS flavor leans to problems**: clean is 4 of 30 js slots in junior and 2 of 20 in senior (mid is balanced at 10 of 30). Move two or three clean slots per cell to js.
5. **`.pipe()` is always a smell and `pipeline` always clean**; `dangerouslySetInnerHTML` is a bug 3 times and clean once. Acceptable, but one clean `.pipe()` with full error handling, or a second sanitised-HTML clean, would help.
6. **Gaps against the catalogs.** React: no missing-effect-cleanup bug (fixed by the react-mid-037 replacement), no clean error boundary (react-mid-051 replacement), no premature-memoization bug or smell (only traps defending the absence of memo), no timezone/date bug. Node: no "forgot return after sending the response" bug (node-junior-055 replacement), no EventEmitter listener leak.
7. **Junior and mid are everyday material** on the whole. Level outliers: react-junior-019 and 069 are mid concepts; node-senior-014 and react-senior-033 are mid difficulty; node-mid-046 and 057 are senior-leaning but fine.
8. **Writer brief additions** (apply to all React and Node writers): navigation, geolocation, object URLs, observers, drag-and-drop and layout must sit behind injected props or stubs; Express 5 wildcard syntax and read-only `req.query`; `if (promise)` fails tsc; performance bugs must name their counter; smell slots must not contain a real defect.
9. **Security slots are safe to ship**: every one is demonstrable with a harmless input (`.example` hosts, in-memory SQLite, a `constructor` key, `..%2F` against a temp directory). node-mid-075 must restore `Object.prototype` in its test teardown.
