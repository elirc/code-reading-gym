# Quality council, gold set B

Reviewer: adversarial council pass, 2026-11-09. Node v22.16.0, React 18.3.1, vitest 5.1.0, Express 5.3.0.
Snippets: `react-mid-006` (clean trap) and `node-senior-008` (senior security bug).
Probes live in `.cache/council-gold-b/` (git-ignored). Nothing under content/, verify/, src/, scripts/, plan/ or docs/ was edited.

| Snippet | Realism | Correctness | Teaching | Write-up | Verdict |
| --- | --- | --- | --- | --- | --- |
| react-mid-006 | 4 | 4 | 5 | 4 | fix |
| node-senior-008 | 5 | 3 | 5 | 4 | fix |

Both pass `npm run verify -- --only <id> --no-cache` and `npm run validate -- --only <id>` as shipped.
Every line reference in both files was checked against the numbered code block and is correct.

---

## react-mid-006

### Cold read (code block only)

Verdict before reading anything else: clean. The effect declares `ignore` per run, flips it in the cleanup, and guards
both the success and the failure write. Things I wrote down cold:

- L14: a synchronous `setPlaces([])` in the effect body, with a fresh array each time, so it re-renders even when the
  list is already empty.
- Old results stay visible while a new term loads, and stay clickable.
- A failed lookup is silent and looks like "no matches".
- No abort, so superseded requests still run.
- The list is a plain `ul` of buttons with no combobox or live-region semantics.
- Tell: none in the code. `let ignore` is the React docs' own name, which is fair for a trap. Reads like committed code.

### Issues

1. **major, Code L14 (and the "clean" claim).** `setPlaces([])` synchronously in the effect body is an error under the
   current recommended React lint preset. Evidence: `eslint-plugin-react-hooks` 7.1.1, recommended flat config, on the
   extracted `original.tsx` reports `14:7 error ... Calling setState synchronously within an effect can trigger
   cascading renders (react-hooks/set-state-in-effect)`. A Profiler probe confirms the cost: 2 commits on mount with an
   empty query and 2 commits for `""` to `"s"`, where 1 is enough. A clean gold example must not fail the React team's
   own lint preset, and the write-up mentions L14 only to say it "cannot be late". Suggested fix: drop the branch's
   state write and derive instead (`if (term.length < MIN_QUERY_LENGTH) return;` in the effect, then
   `const visible = term.length < MIN_QUERY_LENGTH ? [] : places;`). That version is lint-clean. A `{ term, places }`
   keyed state is also lint-clean. A functional bail-out (`prev.length === 0 ? prev : []`) still trips the rule. The
   harness and Q3 ("returns on line 15") need to follow whichever is chosen.

2. **minor, Write-up "Why it matters", paragraph 1.** The stated cost of the missing guard ("pick an address that does
   not match what they typed ... a parcel sent to the wrong place") is overstated, and the clean code has the same
   window. Evidence: probe renders `"spr"` results, switches to `"main street 12"` whose request never settles; the
   list still shows `Spruce Grove, AB` and clicking it calls `onSelect` with that place. The user always picks a label
   they can read. Suggested fix: describe the real cost (the list silently changes to results for an older term after
   the user has stopped typing) and drop the parcel sentence.

3. **minor, Review L13-16 nit.** "Only a short or failed query clears them" is incomplete: a successful empty response
   clears the list too (probe confirmed). It also omits that stale suggestions persist for as long as the newer
   request hangs, since there is no timeout. The comment is anchored on L13-16 but describes behaviour that comes from
   L18-24. Suggested fix: re-anchor to L18-21 and say "until the next response, success or failure, lands".

4. **minor, Write-up "Why it matters", last paragraph.** "It guarantees that the list never shows a response from a
   superseded request" contradicts the next sentence (previous results stay visible while the next ones load).
   Precise wording: a response that arrives after its request was superseded is never written to state.

5. **minor, Review: no accessibility comment.** A strict React reviewer would at least ask about the dropdown: no
   `aria-live` or combobox wiring, so a screen-reader user is not told suggestions appeared, and there is no arrow-key
   navigation. Not blocking for a list of real buttons, but a gold clean example should carry it as a `question`
   comment so learners see it was considered. Not verified with a screen reader.

6. **minor, Review L18 and Write-up "What makes this good".** Three statements rest on "the parent debounces", which
   only the context line says. That is fair (the learner sees the context before reading), but nothing in the code
   supports it. Renaming the prop `debouncedQuery` would put the evidence in the code. Optional.

7. **minor, harness `snippet.test.tsx` lines 19-36 (`vi.mock('react')` setter counter).** The trick works today.
   Evidence: mutants with a removed guard or cleanup fail on the count assertions (`expected 1 to be +0`). It is
   fragile in three ways, each shown by a mutant:
   - Hooks reached through the default export (`React.useState`) are not wrapped. With every guard and the cleanup
     removed (`m5`), "nothing is applied after unmount" still passes.
   - `useReducer` is not wrapped. With only the unmount protection broken (`m8`), the unmount test passes.
   - There is no positive control: no test asserts the counter ever increments, so a silently unapplied mock would
     make every count assertion vacuous.
   The StrictMode test caught both `m5` and `m8` through the DOM, so the suite as a whole held. Suggested fix: add one
   assertion that `setterCalls.count` is greater than 0 after a current response is applied, and note in the comment
   that the counter only sees named `useState` imports.

8. **minor, harness is tight against two correct alternatives.**
   - L98 and L193 pin `searchPlaces` call arguments to `[['spr'], ['spri']]`. The review's own L18 suggestion (pass an
     `AbortSignal`) fails 2 tests for that reason alone (`a3`).
   - L134 pins stale-while-loading. A keyed-state design that never shows old results for a new term fails 1 test
     (`a4`).
   Acceptable as characterization of this snippet, but say so in the header comment.

9. **minor, Q1 and Q3.** Q1's explanation does not address its third distractor (the L15 early return); only Q3 does,
   and Q3's prompt restates that distractor's premise. Add one clause to Q1's explanation.

### What held up

- Mutation testing: all 6 wrong variants are killed. No then-guard: 5 failures. No catch-guard: 2. No cleanup: 6.
  Shared `isMounted` ref: 5. Default-import with no guards: 5. Term-compare ref with no unmount protection: 2.
- Alternative correct implementations pass 10/10: request-id counter, async/await with the flag, bail-out clear.
- Claims about cleanup order, unmount, StrictMode (two requests, only the second applies), A to B to A, late failure,
  trailing space: all confirmed by the harness or my probe.
- The `isMounted`-ref claim in "What to notice" is confirmed by the `m4` mutant: it fails the out-of-order tests.
- Go deeper: fetched react.dev. "Synchronizing with Effects" has a "Fetching data" subsection using `let ignore`.
  "You Might Not Need an Effect" has a "Fetching data" subsection using the same flag. MDN "AbortController" is
  vouched for from memory, not fetched.
- Not verified: the HTTP/1.1 per-host connection-limit remark and the TanStack Query sentence (both standard, not run).

---

## node-senior-008

### Cold read (code block only)

Verdict before reading anything else: bug, open redirect at L29. `startsWith(config.appOrigin)` accepts
`https://app.ledgerly.example.attacker.example/`, `...example@attacker.example/` and any port. I attacked the rest
cold and found no second vulnerability: state is random, bound to a cookie, compared in constant time and consumed
once; the PKCE verifier is 43 characters and stays server-side; a new session ID is minted; cookie flags are right.
Design-level notes only: `returnTo` is stored unvalidated and unbounded by unauthenticated requests, the catch
discards the provider error, and relative `returnTo` values fall back to the dashboard. Tell: none. Reads like real
code.

### Issues

1. **major, Fixed version `resolveReturnTo` and Write-up "Fixed version".** The shipped fix accepts a non-HTTP scheme
   that the buggy original rejected. `URL.parse('blob:https://app.ledgerly.example/5f3c').origin` is
   `https://app.ledgerly.example` in Node 22, so origin equality passes. Evidence: through real Express 5, `improved`
   answers `302 Location: blob:https://app.ledgerly.example/5f3c`; `original` answers the dashboard. I expect browsers
   to refuse a redirect to `blob:` (not verified in a browser), and an attacker cannot mint a blob URL in the app's
   origin without script there, so I found no exploit. I also could not get an off-origin https redirect past the fix
   with userinfo, ports, backslashes, tabs, newlines, percent-encoded dots, fullwidth dots, IDN homoglyphs, trailing
   dot, `javascript:` or `data:`. The problem is the teaching: the write-up and the third takeaway present "compare the
   parsed `origin`" as sufficient, and the harness's invariant test checks `new URL(...).origin`, which has the same
   blind spot. Suggested fix: also require `target.protocol === 'https:'` (or compare against the config's protocol),
   and add one sentence on `blob:` origins.

2. **major, harness `snippet.test.ts` is loose against plausible wrong fixes.** Each of these passes 19/19 when
   substituted for `resolveReturnTo`:
   - `hostname.endsWith('ledgerly.example')` with https and default port required. This is the exact wrong fix Q3
     teaches. It redirects to `https://attacker-ledgerly.example/dashboard`.
   - Host-only comparison. It redirects to `http://app.ledgerly.example/invoices` (scheme downgrade).
   - A blocklist of the next character (`.`, `@`, `:`, `%`) after the prefix. It redirects to
     `https://app.ledgerly.example-attacker.example/`, `https://app.ledgerly.examples/` and the fullwidth-dot form.
   Suggested fix: add cases for a look-alike registrable name, `http://` on the same host, a hyphen or letter
   continuing the last label, and `blob:`; make the invariant test assert `protocol === 'https:'` as well as origin.

3. **major (factual), Write-up "Fixed version", "Two deliberate details".** "Spellings of our own origin that the
   prefix test turned away, such as an uppercase host or an explicit `:443`, are now accepted" is wrong for `:443`.
   Evidence: `'https://app.ledgerly.example:443/x'.startsWith(appOrigin)` is true, and the original answers
   `302 Location: https://app.ledgerly.example:443/x`. Only the uppercase spelling was turned away. Suggested fix:
   "an uppercase host, or leading whitespace, is now accepted; an explicit `:443` is now normalized away".

4. **minor, Write-up "What to notice", paragraph 3.** The list of continuations (`.`, `@`, `:`) misses the simplest
   one: the last label itself can keep going. Evidence: `https://app.ledgerly.example-attacker.example/` and
   `https://app.ledgerly.examples/` both pass the prefix test and parse to foreign origins. In real terms that is
   `.com` to `.community`. It is the reason a "next character" blocklist fails, so one clause is worth adding.

5. **minor, Write-up "Fixed version", residual-risk paragraph.** Honest about same-origin redirectors and GET side
   effects. Missing: the fix forwards userinfo. Evidence: `https://user:pw@app.ledgerly.example/x` comes back as
   `302 Location: https://user:pw@app.ledgerly.example/x`. Harmless but untidy; rebuild from `pathname + search +
   hash` or reject non-empty `username`/`password`.

6. **minor, Write-up, `URL.parse` availability.** "Exists in current Node 22 releases" is true but vague. The Node
   v22 docs say "Added in: v22.1.0" (fetched). The spec's Node convention is "Node 20+", where `URL.parse` does not
   exist. State the version, or use `URL.canParse` (v18.17.0 / v19.9.0) or `try`/`catch` in the fixed code so gold
   code runs on the spec's floor.

7. **minor, harness is tight against two correct alternatives.**
   - Resolving against the app origin (`URL.parse(returnTo, config.appOrigin)` plus origin compare), which the
     write-up itself recommends for the relative-path design, fails the "bare path" case (1 failure).
   - Redirecting to path only after an origin check fails 5 tests, because legitimate targets are asserted with
     `toBe(returnTo)` and the invariant calls `new URL()` on a relative value.
   These pin product choices, not the security property. Assert "resolves to the app origin and the same path"
   instead, or say in the header that absolute-only is deliberate.

8. **minor, Write-up "Why it matters".** "A page the attacker controls, whose address begins with the product's
   hostname" is true only for the longer-hostname form. With the `@` form the address bar shows `attacker.example`.

### What held up

- Every other URL claim was run on Node 22.16.0 and is correct:
  - The three origins quoted in "What to notice".
  - `/invoices` and `//attacker.example` return `null` from `URL.parse` with no base.
  - A bare origin gains a trailing slash; an uppercase host is normalized.
  - `/\attacker.example` and a tab between two slashes both resolve to `https://attacker.example` against the app
    origin, and both pass the naive "starts with `/` but not `//`" check.
  - `startsWith(origin + '/')` closes all the shapes I tried and rejects the bare origin.
- Q1 key is right for all five options. Q2 (line 29) is right. Q3 key is right and unique: the four hostnames are as
  the explanation states.
- "First 28 characters": the origin string is 28 characters long.
- `timingSafeEqual` throws `ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH` on unequal lengths, as the L21-25 praise says.
- Real Express 5 run: the state cookie is `HttpOnly; Secure; SameSite=Lax; Path=/auth`, it is cleared on callback,
  and the session cookie is host-only. The harness fails 4 tests on `original` and passes 19 on `improved`, matching
  NOTES.md. A `try`/`catch` `new URL` fix and the slash-prefix fix both pass 19/19.
- Go deeper: OWASP "Unvalidated Redirects and Forwards Cheat Sheet" confirmed by fetch. CWE-601: the fetch confirmed
  "URL Redirection to Untrusted Site"; the "('Open Redirect')" suffix is from memory. WHATWG "URL parsing" section
  name is from memory, not fetched.
- Not verified: browser behaviour for a redirect to `blob:` and for userinfo in a `Location` header; the claim that
  the Referer does not leak the callback URL across the redirect.

---

## Lessons for the writer brief

1. Lint clean snippets with the language's current recommended preset before calling them clean. For React that is
   `eslint-plugin-react-hooks` recommended, which now errors on synchronous `setState` in an effect body.
2. When a write-up says "X was rejected before and is accepted now", run both versions on X. The `:443` error came
   from reasoning about the fix without running the original.
3. A security fix must be tested against inputs the original rejected, not only the ones it accepted. Parsing opens
   new shapes (`blob:` origins, userinfo, normalization) that a string test never let through.
4. A bug harness should also fail the wrong fixes the snippet's own questions discuss. If Q3 teaches that
   `endsWith` is wrong, a test must reject it.
5. Separate security or correctness assertions from product choices in the harness (exact call arguments, absolute
   versus relative targets, stale-while-loading), and label the latter.
6. Mock-based instrumentation needs a positive control (assert the counter moves when it should) and a comment on
   what it cannot see (default-import hooks, `useReducer`).
7. Guarantee sentences must survive the adjacent caveat. "Never shows a superseded response" next to "old results
   stay visible" is a contradiction a careful reader will catch.
8. State the cost of a bug in terms the clean version does not share. If the clean code has the same window, the
   "why it matters" example is wrong.
9. Version claims need the exact version ("added in v22.1.0") and should respect the spec's runtime floor.
10. On clean snippets, list the things a strict reviewer would ask about (accessibility, silent errors, stale
    display) as `question` or `nit` comments, so the learner sees they were weighed.

## Probe index (`.cache/council-gold-b/`)

- `url-probe.mjs`: Node 22 `URL` behaviour for about 45 inputs, the fixed resolver, the Q3 proposal.
- `express-probe.ts`: both handlers behind real Express 5, 14 `returnTo` values each.
- `wrongfix-probe.mjs`: wrong-fix resolvers against inputs the harness lacks.
- `gen-react.mjs`, `gen-node.mjs`: build mutant and alternative harness copies under `h/verify/`.
- `render-probe.test.tsx`: commit counts, stale-list click, empty success, A to B to A under StrictMode.
- `react-run.log`, `react-run2.log`, `node-run.log`, `probe-run.log`: vitest output.
- `lint/`: the ESLint config and the derive variant used for the lint check (run from a scratch directory outside
  the repo; no packages were added to the project).
