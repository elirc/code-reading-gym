# Gold recheck B: ts-mid-001 and node-senior-008

Reviewer: fresh adversarial pass, 2026-11-09, repo at `1003080`. Node v22.16.0, Express 5.3.0, TypeScript 5.9.
Probes and logs are in `.cache/council-gold2b/`. Nothing outside that directory and this file was edited.

| Snippet | Blockers | Major | Minor | Verdict |
| --- | --- | --- | --- | --- |
| ts-mid-001 | 0 | 1 | 4 | fix (questions only) |
| node-senior-008 | 0 | 2 | 4 | fix (harness inputs, questions) |

Gates, both snippets:

```
npm run validate -- --only <id>            -> 1 snippet checked (of 4), 0 errors, 0 warnings
npm run verify -- --only <id> --no-cache   -> harness ok | vitest:original ok (failed as required) | vitest:improved ok | sabotage ok | strength skip | tsc ok
```

Every line reference in both files (review `L` refs, `line` answers, "line N" in prose) was checked against
`npm run lines` output and is exact. All findings from `gold-a.md` (ts) and `gold-b.md` (node) are fixed as described
there; none regressed.

---

## ts-mid-001

### Findings

1. **major (pattern risk) | Q2 and Q3 prompts | later prompts state the answer to Q1 and the kind, before reveal.**
   Q1 asks what `shouldNotify` returns after an unmute. Q2's prompt is "Which line makes a conversation the user has
   unmuted still count as muted?", which says the answer to Q1 is `false`. Q3 opens "A teammate proposes fixing the
   report". Questions are shown before reveal and the learner can step between them freely
   (`src/components/Questions.tsx:64-72`: the step buttons have no ordering lock), so opening Q2 answers Q1 and
   settles bug versus clean. The spec asks for a line question that locates the bug, so some leak is built in, but
   the prompt wording decides how much. This needs an orchestrator decision, because 480 question sets will copy it.
   Suggested rewrite, keeping the same keys:
   - Q2: "In the 11:00 case from Q1, which line computes the muted or not-muted answer that `shouldNotify` acts on?"
     (answer 25).
   - Q3: "A teammate proposes changing `unmute` to also set `mutedUntil: null`, leaving line 25 alone. For which
     states would `isMuted` answer differently afterwards, and for which would it answer the same as today?"
   Alternative: lock question order in the app so a later prompt is visible only after the earlier one is locked in.

2. **minor | Q1 option 3 | removable by logic alone.** "`true` at 11:00, though it would have been `false` before
   10:00" is option 1 plus a true extra clause (before 10:00 the mute is on in any reading). If `true` were right, two
   options would be right, so a test-wise learner discards both and is left with `false` or "throws". Suggested
   fix: drop option 3 (three options are allowed), or replace it with an outcome that is not a variant of another
   option.

3. **minor | Q2 prompt | line 20 is half-defensible.** "Which line makes ... still count as muted" can be read as the
   line that leaves the stale timestamp (20). The contract on line 3 makes 25 the right answer, and review L20 says
   so, but the line question accepts only 25. "Which line decides ..." (see the rewrite in finding 1) removes the
   second reading.

4. **minor | front matter `bug_class: short-circuit-mistake`, Go deeper item 1.** The defect is a guard missing from
   one alternative of an `||`. Nothing depends on evaluation order or short-circuiting: the result is the same with a
   non-short-circuit OR. The write-up never uses the term, and the MDN "short-circuit evaluation" reference teaches
   something the snippet does not exercise. Either the slot's class should be a boolean-logic class, or the
   reference should be one that matches (MDN "Logical AND (&&)" / "Operator precedence" for grouping). Real pages;
   relevance is the issue.

5. **minor | Q3 answer and review L20 | "states already saved" assumes persistence the reader was not told about.**
   The context line says "per-conversation mute state in a chat client" and nothing about storage. The argument
   still holds without it (any writer that follows the line 3 contract), but the model answer leads with stored
   states. Add "persisted locally" to the context, or lead the answer with the contract and keep storage second.

### Held up

- One bug only. `until > now` agrees with "epoch ms when the mute lapses" (lapsed at equality); mention bypass is a
  product rule and is raised as a question; expired-but-flagged states read correctly; `mute(now, 0)` is unmuted.
- Fix is one line, minimal and complete. `tsc --strict` probe (`.cache/council-gold2b/tsc/narrow.ts`): the fixed
  predicate compiles with no `until !== null`; removing the guard from the original form gives
  `error TS18047: 'until' is possibly 'null'`, as the write-up says the compiler demands.
- Harness on the original: 3 fail by plain assertion, 7 pass. Wrong fixes, each substituted in a scratch root:

  | Variant | Result |
  | --- | --- |
  | clear `mutedUntil` in `unmute`, predicate unchanged | killed (stored-state test) |
  | `unmute` returns `mutedUntil: 0` | killed |
  | `state.muted && until !== null && until > now` | killed (indefinite mute) |
  | `state.muted && (until === null \|\| until >= now)` | killed (boundary) |
  | `return state.muted` | killed (expiry) |
  | guard added to `shouldNotify` only | killed (2 tests) |
  | mutate-in-place unmute that clears | killed (2 tests) |
  | flag written into both alternatives (correct, different shape) | passes 10/10 |

- No tells: three ordinary doc comments, formatter-stable, title and context neutral.
- Write-up is a reading path (contract, the one reader of both fields, each alternative alone, then the writer that
  produces the state). References exist: MDN "Logical OR (||)" has a short-circuit section; the TypeScript Handbook
  "Narrowing" page has a discriminated-unions section (both from memory, not fetched).

---

## node-senior-008

### Findings

1. **major | `verify/node/node-senior-008/snippet.test.ts`, `OTHER_HOSTILE` | three unsafe fixes pass every security
   test.** Rule A5 says a bug harness must fail the plausible wrong fixes. Substituting each resolver below for
   `resolveReturnTo` in a scratch root and running the shipped test file:

   ```
   n-regexUnescapedDots               pass=29 fail=0 (security=0) passed
   n-regexCaseInsensitiveUnescaped    pass=29 fail=0 (security=0) passed
   n-relOrPlusSlash                   pass=28 fail=1 (security=0)   only "product choice: ... bare path" fails
   n-relOnlyNaive                     pass=27 fail=2 (security=0)   only product-choice tests fail
   n-httpsAndIncludes                 pass=28 fail=1 (security=0)   only "product choice: ... credentials" fails
   ```

   Product-choice tests are labelled "safe either way", so a reviewer following the header comment would accept all
   five. Counter-examples (`probe.mjs`, landing origin as a browser resolves it against the callback URL):

   ```
   /^https:\/\/app.ledgerly.example\//            "https://appxledgerly.example/invoices"          -> https://appxledgerly.example
   startsWith('/') && !startsWith('//') -> as is  "/\\attacker.example/invoices"                   -> https://attacker.example
   startsWith('https://') && includes(host + '/') "https://attacker.example/app.ledgerly.example/" -> https://attacker.example
   ```

   The second is the wrong fix the write-up itself names ("starts with `/` but not `//`"), and the third is the shape
   of Q1 option 3 and Q3 option 4. Real Express 5 sends the backslash through unchanged
   (`Location: "/\\attacker.example/invoices"`, `express-probe.mjs`). Add to `OTHER_HOSTILE`:

   ```ts
   ['a host that differs where the origin has a dot (unescaped regex)', 'https://appxledgerly.example/invoices'],
   ['a backslash path (naive relative-path check)', '/\\attacker.example/invoices'],
   ['the app origin inside another site\'s path (substring test)', 'https://attacker.example/app.ledgerly.example/'],
   ['the app origin inside another site\'s query (substring test)', 'https://attacker.example/?next=https://app.ledgerly.example/'],
   ```

   The shipped fix falls back to the dashboard for all four, so `improved` stays green and the original's failure
   count stays 7. Update the NOTES.md table with the three resolvers.

2. **major (pattern risk) | Q1, Q2, Q3 prompts | every prompt presupposes the flaw.** Same mechanism as ts finding 1:
   "send the browser to a host other than", "lets a foreign host through", "would that version still redirect
   off-site". Opening the Questions panel tells the learner it is a security bug in the redirect before they have
   judged the code. Q1 can be made kind-neutral without losing anything: "For each value, which host does the browser
   end up on after line 85? Select the values that end on `app.ledgerly.example`." (keys invert: options 1, 3, 5).
   Q2 and Q3 need the same decision as ts.

3. **minor | Write-up, "Relative paths only" bullet | the tab claim is true of the parser and false through this
   module's sink.** "tabs and newlines are stripped before parsing, so a tab between two slashes does the same" holds
   for `new URL('/\t/attacker.example', origin)`. But Express 5 `res.redirect` percent-encodes the tab:

   ```
   302 "/\t/attacker.example/invoices"   Location: "/%09/attacker.example/invoices"   lands on: https://app.ledgerly.example
   302 "/\\attacker.example/invoices"    Location: "/\\attacker.example/invoices"     lands on: https://attacker.example
   ```

   A senior reader who tries it will find the tab variant does not leave the site. Suggested wording: "tabs and
   newlines are stripped by the URL parser, so a tab between two slashes parses the same way; Express happens to
   percent-encode it in `Location`, the backslash goes through as is, and a check should not depend on either."
   Related: the harness's fake `redirect` records the raw string, so its `landing()` is stricter than Express for
   control characters. That errs on the safe side; one line in the header comment would say so.

4. **minor | Fixed version, `target.protocol === 'https:'` and the "Origin alone is not enough" bullet.** The context
   says the origin is `https://app.ledgerly.example` "in production", which implies other values elsewhere. With an
   `http://localhost:3000` origin the fixed resolver sends every `returnTo` to the dashboard, silently. The scheme
   check exists only to exclude `blob:` (origin equality already covers http versus https), so
   `(target.protocol === 'https:' || target.protocol === 'http:') && target.origin === config.appOrigin` gives the
   same protection with no environment coupling. If hard-coding stays, say in the bullet that non-https origins fall
   back by design. (The remark that `secure` cookies justify it is weaker than it reads: browsers accept `Secure`
   cookies on `http://localhost`; from memory, not tested here.)

5. **minor | front matter `context` | the context names exactly the two operands of the defect line.** "The SPA sends
   its current absolute URL as returnTo; config.appOrigin is https://app.ledgerly.example" is needed to judge line 29,
   but it is the only detail given beyond the framework. Dilute it with equally specific neutral facts (provider is
   OIDC with PKCE, pending logins and sessions live in Redis) so the context does not read as a pointer. As a
   pattern: a context line that lists only the inputs of the bug line is a location tell.

6. **minor | Review, missing comment on L39 / L53 | one state cookie per browser.** Two tabs starting sign-in share
   `ledgerly_oauth_state`; the second overwrites the first, the first callback then answers 400 and clears the
   cookie, and the second fails as well. Not a vulnerability and common in real code, but it is the functional
   question a senior reviewer asks about this design, and the L53-66 praise ("a state works once and only in the
   browser that started the flow") reads as if nothing is left to ask. Suggested `question` comment on L39: "One
   cookie name for every login attempt: a second tab overwrites the first tab's state and both callbacks then fail.
   Acceptable for now, or should the cookie name carry a short per-attempt suffix?"

### Second-flaw hunt (none found that blocks)

State is 256 bits, bound to an `HttpOnly; Secure; SameSite=Lax; Path=/auth` cookie, compared before the store is
touched and consumed with `take`; the cookie is cleared on every callback path (`clearCookie` header confirmed:
`ledgerly_oauth_state=; Path=/auth; Expires=Thu, 01 Jan 1970`). PKCE verifier is 43 characters and never leaves the
server. A new session ID is minted after the exchange; the session cookie is host-only. Error bodies are fixed
strings. No header injection: Express encodes CR and LF (`Location: ".../%0D%0ASet-Cookie:%20a=b"`). `returnTo` that
is an array is dropped by the `typeof` check. The constant-time compare is not load-bearing (the requester supplies
both values) but is harmless and the praise is accurate about how it is written. Unbounded unauthenticated writes to
the pending store are covered by the L36-38 comment. Provider `error=` callbacks get the generic 400, which is fine.

### Held up

- **The fixed resolver is safe against everything tried.** 74 inputs through `probe.mjs`, off-site results: 0.
  Covered: longer hostname with and without path, userinfo (`@`, `user:pw@`, empty `@`, `:@`), backslash before `@`
  and before `.`, `/\`, `//`, `/..//`, `https:\\`, `https:/\`, `https:host`, `https:///`, scheme-relative, tab, LF
  and CRLF inside the host, leading space and NUL, upper-case scheme and host, `:443`, `:0443`, empty port, `:8443`,
  trailing dot, `%2e`, `%00`, `%40`, fullwidth and ideographic dots, one-dot leader, soft hyphen, zero-width space,
  fullwidth `@` and `/`, Cyrillic homoglyph, `xn--` label, `#@` and `?@`, the origin in another site's path, query
  and fragment, `http:`, `ftp:`, `wss:`, `javascript:` (two forms), `data:`, `blob:`, `view-source:`, `filesystem:`,
  IPv6 and hex-IPv4 hosts, bare and relative paths, empty and blank strings, over-long input. Because the redirect
  uses `target.href`, backslash and whitespace forms come back normalized
  (`"https://app.ledgerly.example\\@evil.test" -> "https://app.ledgerly.example/@evil.test"`).
- **Every URL statement in the write-up was run and is correct**: the three origins in "What to notice", the two
  label-continuation hosts, `blob:` origin and scheme, credentials origin, `new URL` throwing on `/invoices` and
  `//attacker.example` with no base, backslash and tab resolution against the app origin, bare origin gaining a
  slash, `:443` dropped, upper-case host and leading whitespace rejected before and accepted now, "first 28
  characters", `timingSafeEqual` throwing `ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH`. `URL.parse` exists on v22.16.0;
  "added in v22.1.0" is from memory and matches the earlier reviewer's fetch.
- **`startsWith(origin + '/')` is a safe fix, not a wrong one**, as the write-up says: 29/29, and no input above got
  past it. The harness is right to pass it. A next-character allowlist (`rest === '' || /^[\/?#]/`) also passes and
  is also safe.
- Wrong fixes the harness does kill: hostname-only (3 security tests), hostname plus https (2, port), hostname
  suffix with and without a leading dot (4 and 2), origin with no scheme check (2, `blob:`), unanchored regex and
  `includes(origin + '/')` (2 each, `blob:`), two next-character blocklists (3 and 1), legacy `url.parse` host
  compare (2, `%2e`). Correct alternatives that only trip a labelled product choice: host plus https, origin plus
  https returning the raw string.
- Original: 7 fail by assertion, 22 pass; improved 29 pass; matches NOTES.md.
- Q1 keys are right for all five options, Q2 is 29, Q3's key is unique (`[false, true, false, false]` for the suffix
  test). Distractors are the shapes people expect to be dangerous.
- References: OWASP "Unvalidated Redirects and Forwards Cheat Sheet", CWE-601 with that title, and a "URL parsing"
  section in the WHATWG URL Standard all exist (from memory, not fetched in this pass).
- Not verified: browser handling of userinfo in a `Location` header, and that the Referer does not carry the
  callback URL across the redirect (standard behaviour, not run).

---

## `strength skip` on bug harnesses

Not a hole in what it covers. `scripts/verify.ts:761-763` pushes a skipped `strength` check for `kind === 'bug'`
because the rule (2 or more tests, at least one passing on the original) is enforced inside the original run:
`reproduction()` at `verify.ts:152-167`, called from `classifyVitest` (`:249-250`) and its pytest twin. Two things
around it are worth fixing:

- The word `skip` in a gate summary reads as "not checked". Print `strength ok (in original run)` or drop the column
  for bugs.
- `docs/amendments.md` A5 opens with "enforced by `npm run validate` / `npm run verify`" and then lists "a bug harness
  must also fail the plausible wrong fixes". Nothing in `scripts/` does that (no wrong-fix or mutant step exists), and
  node finding 1 is what gets through. Either mark that sentence "by review", or add an optional
  `verify/<lang>/<id>/wrong-fixes/*.ts` convention: each file is a full replacement for `original`, and verify
  requires the harness to fail on every one. The scratch generator in `.cache/council-gold2b/gen.mjs` and `gen2.mjs`
  is 60 lines and does exactly this.

---

## Lessons for the writer brief

1. Write every question prompt so it could sit unchanged on a clean snippet: ask for an outcome ("what is returned",
   "which host", "which line computes X"). Never use "fix", "report", "still", "lets through" or "wrong" in a
   prompt. No prompt may state or imply the answer to another question in the same set.
2. No MCQ option may be another option plus an extra clause. If two options would be true together, both are
   eliminated for free.
3. A line question uses a verb that picks one line ("decides", "computes", "compares"), not "makes" or "causes",
   which fit every line on the causal path.
4. For a bug harness, list the wrong fixes named anywhere in the snippet's own questions, review and write-up, and
   give each one an input that defeats it. For URL or path validators always include: a host that differs where the
   pattern has a dot, a backslash path, and the trusted value embedded in another site's path and query.
5. A claim about what a parser does must also be true at the sink the snippet uses. Run the hostile value through
   the real framework call (`res.redirect`, `send_file`, the ORM) and quote what came out.
6. A fix must not hard-code a value the context says varies by environment unless the write-up states the
   consequence.
7. The context line gives the setting, not only the inputs of the defect line. If it carries a fact the learner
   needs for the bug, it carries two or three unrelated facts of the same grain as well.
8. Praise on a mechanism does not close the topic: where a design has a known functional limit (one cookie per
   browser, single-slot caches), add a `question` comment so the learner sees it was weighed.
9. `bug_class` and "Go deeper" must name the mechanism the snippet exercises. If the write-up never uses the class's
   term, the class or the reference is wrong.

## Probe index (`.cache/council-gold2b/`)

- `gen.mjs`, `gen2.mjs`: build wrong-fix copies of both harnesses under `wf/verify/`. `sum.mjs` summarizes
  `wf-report.json`. Run: `CRG_TARGET=original node node_modules/vitest/vitest.mjs run --config <abs>/scripts/vitest.verify.config.ts --root <abs>/.cache/council-gold2b/wf --reporter=json --outputFile=...`
  (the `t-b-fixed` row is a generator slip: it picked the two-line illustration block, not the fixed file; the real
  fixed file is covered by `npm run verify`).
- `probe.mjs`: 74 attack inputs against the fixed and original resolvers, every write-up URL claim, Q1 and Q3 keys,
  counter-examples for the surviving wrong fixes.
- `express-probe.mjs`: real Express 5 `Location` and `Set-Cookie` headers for seven raw values (port 0).
- `tsc/narrow.ts`: narrowing and TS18047 check.
- `verify-ts.log`, `verify-node.log`: gate output.
