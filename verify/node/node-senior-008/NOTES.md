# node-senior-008 notes

No deviation from the slot brief. Choices worth knowing about:

- The snippet shows both handlers (`startLogin` and `handleCallback`), not the callback alone. The untrusted
  `returnTo` enters at login start and is redirected to in the callback, so the reader needs both to trace
  source to sink. The flawed check is the one the brief names: `returnTo.startsWith(config.appOrigin)`.
- The harness drives the exported handlers with fake `req`/`res` objects; the validator is not exported.
  `config.ts`, `identityProvider.ts`, `pendingLogins.ts` and `sessionStore.ts` are in-memory stubs for the
  snippet's relative imports. `req.cookies` assumes cookie-parser, which the front-matter `context` states;
  the fake request supplies the object directly.
- The fix uses `try`/`catch` around `new URL` so it runs on the spec's Node 20 floor (`URL.parse` is v22.1.0+).
  It requires `https:` as well as origin equality, because a `blob:https://app…` URL reports the app's origin,
  and it refuses URLs with a username or password. Hard-coding `https:` is deliberate: the module already sets
  `secure` cookies.

## Harness layout

Tests are split into a security property (the browser ends up on `https://app.ledgerly.example`, checked by
resolving the `Location` value against the callback URL and asserting scheme and origin) and labelled product
choices (exact redirect string, dashboard fallback, absolute-only, credentials refused).

Expected on `original`: 7 assertion failures, all security tests (longer hostname, userinfo `@`, other port,
hyphen and letter continuing the last label, percent-encoded dot, and the sweep); 22 pass. On `improved`: 29 pass.

Checked by substituting other resolvers for `resolveReturnTo` (temporary copies, not kept):

| Resolver | Result |
| --- | --- |
| `hostname.endsWith('ledgerly.example')` (the wrong fix Q3 teaches) | fails security tests |
| host-only comparison | fails security tests (http downgrade) |
| blocklist of the character after the prefix | fails security tests (label extension) |
| origin comparison with no scheme check | fails security tests (`blob:`) |
| `startsWith(origin + '/')` | 29 pass |
| resolve against the app origin, then scheme + origin | security tests pass; 1 product-choice test differs |
| redirect to path only after the check | security tests pass; 3 product-choice tests differ |

Every URL-parsing statement in the write-up, and every "was rejected / is now accepted" sentence, was run
against both resolvers on Node v22.16.0 before it was written. Both code blocks pass
`prettier@3 --check --single-quote --print-width 100`.
