# node-senior-008 notes

No deviation from the slot brief. Two choices worth knowing about:

- The snippet shows both handlers (`startLogin` and `handleCallback`), not the callback alone. The untrusted
  `returnTo` enters at login start and is redirected to in the callback, so the reader needs both to trace
  source to sink. The flawed check is the one the brief names: `returnTo.startsWith(config.appOrigin)`.
- The harness drives the exported handlers with fake `req`/`res` objects; the validator is not exported.
  `config.ts`, `identityProvider.ts`, `pendingLogins.ts` and `sessionStore.ts` are in-memory stubs for the
  snippet's relative imports. `req.cookies` assumes cookie-parser, which the front-matter `context` states;
  the fake request supplies the object directly.

Expected on `original`: 4 assertion failures (longer hostname, userinfo `@`, other port, and the
origin-invariant loop); 15 tests pass. On `improved`: 19 pass.

The fix uses `URL.parse`, checked on the machine's Node v22.16.0. Every URL-parsing statement in the
write-up was run against that runtime's `URL` class before it was written.
