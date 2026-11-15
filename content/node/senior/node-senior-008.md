---
id: node-senior-008
title: Single sign-on login and callback handlers
headline: A prefix test on the return URL accepts hosts that only begin with the app's origin
lang: node
level: senior
kind: bug
topic: security
tags: [open-redirect, url-validation, oauth-callback, string-prefix-check]
smells: []
refactorings: []
bug_class: open-redirect
domain: auth-sessions
context: Express 5 route handlers for "Sign in with SSO" in an invoicing app served from https://app.ledgerly.example, mounted behind cookie-parser. The provider is OIDC with PKCE, pending logins and sessions live in Redis, and the SPA links to the login route with the absolute URL of the page the user was on.
est_minutes: 9
notice_first: L85
---

## Code

```typescript
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { config } from './config';
import { identityProvider, type ProviderIdentity } from './identityProvider';
import { pendingLogins } from './pendingLogins';
import { sessions } from './sessionStore';

const STATE_COOKIE = 'ledgerly_oauth_state';
const SESSION_COOKIE = 'ledgerly_session';
const PENDING_LOGIN_TTL_SECONDS = 10 * 60;
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const MAX_RETURN_TO_LENGTH = 2048;

const callbackUrl = `${config.appOrigin}/auth/callback`;
const homeUrl = `${config.appOrigin}/dashboard`;

function cookieOptions(path: string, seconds: number) {
  return { httpOnly: true, secure: true, sameSite: 'lax' as const, path, maxAge: seconds * 1000 };
}

function sameToken(received: string, expected: string): boolean {
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function resolveReturnTo(returnTo: string | undefined): string {
  if (!returnTo || returnTo.length > MAX_RETURN_TO_LENGTH) return homeUrl;
  return returnTo.startsWith(config.appOrigin) ? returnTo : homeUrl;
}

// GET /auth/login?returnTo=<the page the user was on>
export async function startLogin(req: Request, res: Response): Promise<void> {
  const state = randomBytes(32).toString('base64url');
  const codeVerifier = randomBytes(32).toString('base64url');
  const returnTo = typeof req.query.returnTo === 'string' ? req.query.returnTo : undefined;

  await pendingLogins.save(state, { codeVerifier, returnTo }, PENDING_LOGIN_TTL_SECONDS);
  res.cookie(STATE_COOKIE, state, cookieOptions('/auth', PENDING_LOGIN_TTL_SECONDS));
  res.redirect(
    identityProvider.authorizeUrl({
      state,
      redirectUri: callbackUrl,
      codeChallenge: createHash('sha256').update(codeVerifier).digest('base64url'),
    }),
  );
}

// GET /auth/callback?code=...&state=...
export async function handleCallback(req: Request, res: Response): Promise<void> {
  const { code, state } = req.query;
  const expectedState: unknown = req.cookies?.[STATE_COOKIE];
  res.clearCookie(STATE_COOKIE, { path: '/auth' });

  if (
    typeof code !== 'string' ||
    typeof state !== 'string' ||
    typeof expectedState !== 'string' ||
    !sameToken(state, expectedState)
  ) {
    res.status(400).send('Sign-in could not be completed. Please start again.');
    return;
  }

  const pending = await pendingLogins.take(state);
  if (!pending) {
    res.status(400).send('This sign-in attempt has expired. Please start again.');
    return;
  }

  let identity: ProviderIdentity;
  try {
    identity = await identityProvider.exchangeCode({
      code,
      codeVerifier: pending.codeVerifier,
      redirectUri: callbackUrl,
    });
  } catch {
    res.status(502).send('We could not confirm your sign-in with the provider. Please try again.');
    return;
  }

  const sessionId = await sessions.create(identity, SESSION_TTL_SECONDS);
  res.cookie(SESSION_COOKIE, sessionId, cookieOptions('/', SESSION_TTL_SECONDS));
  res.redirect(resolveReturnTo(pending.returnTo));
}
```

## Questions

### Q1 multi
`config.appOrigin` is `https://app.ledgerly.example`. A user follows a login link carrying one of these `returnTo` values and signs in successfully. For each value, work out which host the browser ends up on after line 85. Select the values that end on `app.ledgerly.example`.
- [x] `https://app.ledgerly.example/invoices/42?tab=history`
  why: An ordinary page of the app; it passes the check and is sent back as it is.
- [ ] `https://app.ledgerly.example.attacker.example/invoices`
  why: It starts with the origin text, so it passes the prefix test, but the hostname keeps going.
- [x] `https://attacker.example/?next=https://app.ledgerly.example/`
  why: It looks dangerous, but it does not start with the origin, so it falls back to the dashboard.
- [ ] `https://app.ledgerly.example@attacker.example/invoices`
  why: It passes the prefix test, and the `@` turns the expected host into a username.
- [x] `//attacker.example/invoices`
  why: The textbook protocol-relative attack, yet it fails the prefix test and falls back too.
> Line 29 asks one thing: do the first 28 characters equal the origin string. The second value continues the hostname past those characters, so the host is `app.ledgerly.example.attacker.example`. The fourth follows them with `@`, which turns everything before it into userinfo and makes `attacker.example` the host. Both of those leave the site. The first is an ordinary page of the app and is sent back as it is. The third and fifth are the shapes people expect to be dangerous, but neither starts with the origin, so both fall back to the dashboard, which is on the app's host.

### Q2 line
Start from the redirect on line 85. Which line makes the final decision about the URL it sends?
answer: 29
> Line 85 is where the redirect is sent and line 36 is where the value enters, but line 29 is the only place the value is judged. It compares characters, and the origin string ends in the middle of the URL's authority, before anything has said the hostname is finished.

### Q3 mcq
Suppose the check that judges `returnTo` were replaced by `new URL(returnTo).hostname.endsWith('ledgerly.example')`, redirecting to `returnTo` whenever that holds. With that version, which value ends on a host other than `app.ledgerly.example`?
- [ ] `https://app.ledgerly.example.attacker.example/dashboard`
  why: Parsing reads the real hostname, which ends with `attacker.example`, so the suffix test rejects it.
- [x] `https://attacker-ledgerly.example/dashboard`
  why: A separate registrable name that anyone can buy, and it still ends with the expected text.
- [ ] `https://app.ledgerly.example@attacker.example/dashboard`
  why: Parsing treats everything before `@` as userinfo, so the hostname is `attacker.example`.
- [ ] `https://attacker.example/app.ledgerly.example`
  why: The expected text is only in the path; the parsed hostname is `attacker.example`.
> Parsing fixes the first, third and fourth: their hostnames are `app.ledgerly.example.attacker.example`, `attacker.example` and `attacker.example`. But a suffix test on the hostname is the same mistake from the other end. `attacker-ledgerly.example` is a separate registrable name that anyone can buy, and it ends with the expected text. The proposal also ignores scheme and port. Check that the scheme is `http:` or `https:` and compare the whole `origin` for equality.

## Review

- L29 | security | `startsWith(config.appOrigin)` checks characters, not the host. `https://app.ledgerly.example.attacker.example/` and `https://app.ledgerly.example@attacker.example/` both pass and both leave the site; the same host on any other port passes too. Parse the value, require an `http:` or `https:` scheme and an `origin` equal to ours, then redirect to the parsed `href`.
- L36-38 | design | `returnTo` is stored exactly as received and judged only at line 85. Checking at the sink is the right place for the decision, but it means the pending-login store holds caller-chosen text for ten minutes and the length cap on line 28 applies after storage. Run the same resolver here as well and store its result, keeping the one at the sink.
- L39 | question | One cookie name for every login attempt: a second tab overwrites the first tab's state and both callbacks then fail. Acceptable for now, or should the cookie name carry a short per-attempt suffix?
- L21-25 | praise | The length check is what makes `timingSafeEqual` safe to call here: it throws on buffers of different length, and an attacker-chosen `state` of any length now gets a plain 400 instead of a 500. Constant time itself buys little for a single-use state the attacker never sees, so the length check is the part worth copying.
- L53-66 | praise | The state cookie is cleared on every path, the query state must match it, and `take` consumes the pending login, so a state works once and only in the browser that started the flow. Keeping the PKCE verifier server-side with it is a good touch.
- L78-81 | design | The catch discards the error and answers 502 for everything. A replayed or expired code (`invalid_grant`) is a 400 for the user and not a provider outage, and neither case is logged. Log the failure and separate the provider's 4xx answers from timeouts.
- L83-84 | praise | A new session ID is minted after authentication, so a pre-login identifier cannot be carried over, and the cookie is `httpOnly`, `secure` and `sameSite: 'lax'`.

## Write-up

### What to notice
Start at the sinks. A redirect is only as safe as the string handed to it, and there are two: line 40 and line 85. Line 40 sends a URL built by the provider client from values the server picked. Line 85 sends `resolveReturnTo(pending.returnTo)`, so trace that backwards: `pending` comes out of the store on line 65, it was written on line 38, and the value came from `req.query.returnTo` on line 36.

Two things on that path look like protection and are not. The value sits in a server-side store, but storage does not change who wrote it. And the state check on lines 55 to 59 is solid, but it proves that this browser started this flow. It says nothing about who composed the link that started it.

That leaves line 29 as the only judgment the value ever receives, so ask what it compares. It compares characters. The browser will not: it parses the string into scheme, userinfo, host, port and path, and goes to the host. The origin string `https://app.ledgerly.example` stops partway through the authority, with nothing after it to say the hostname has ended. So the next characters can keep going. `.attacker.example` extends the hostname. `@attacker.example` reclassifies everything before it as a username. `:8443` picks a different port. Node's `URL` class, which follows the same WHATWG rules browsers do, reports the origins of those three as `https://app.ledgerly.example.attacker.example`, `https://attacker.example` and `https://app.ledgerly.example:8443`. Even a plain letter or hyphen works, because the last label is not finished either: `https://app.ledgerly.examples/` and `https://app.ledgerly.example-attacker.example/` are both foreign hosts. That is why blocking a few "next characters" cannot repair the check.

### Why it matters
The link the victim clicks really is on the product's domain: `https://app.ledgerly.example/auth/login?returnTo=…`. They authenticate with the real identity provider. Only then are they moved to a page the attacker controls; in the longer-hostname form its address even begins with the product's hostname. A "your session expired, sign in again" form at that moment is far more convincing than a cold phishing email: every check the user was taught to make has already passed.

Nothing secret travels with this redirect: the session cookie is host-only and the authorization code was already spent. The damage is borrowed trust, not a stolen token.

### Fixed version
Only `resolveReturnTo` changes. It parses the value, requires an `http:` or `https:` scheme and an origin equal to ours, and refuses embedded credentials.

```typescript
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { config } from './config';
import { identityProvider, type ProviderIdentity } from './identityProvider';
import { pendingLogins } from './pendingLogins';
import { sessions } from './sessionStore';

const STATE_COOKIE = 'ledgerly_oauth_state';
const SESSION_COOKIE = 'ledgerly_session';
const PENDING_LOGIN_TTL_SECONDS = 10 * 60;
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const MAX_RETURN_TO_LENGTH = 2048;

const callbackUrl = `${config.appOrigin}/auth/callback`;
const homeUrl = `${config.appOrigin}/dashboard`;

function cookieOptions(path: string, seconds: number) {
  return { httpOnly: true, secure: true, sameSite: 'lax' as const, path, maxAge: seconds * 1000 };
}

function sameToken(received: string, expected: string): boolean {
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function resolveReturnTo(returnTo: string | undefined): string {
  if (!returnTo || returnTo.length > MAX_RETURN_TO_LENGTH) return homeUrl;
  let target: URL;
  try {
    target = new URL(returnTo);
  } catch {
    return homeUrl;
  }
  const isWeb = target.protocol === 'https:' || target.protocol === 'http:';
  const hasCredentials = target.username !== '' || target.password !== '';
  return isWeb && target.origin === config.appOrigin && !hasCredentials ? target.href : homeUrl;
}

// GET /auth/login?returnTo=<the page the user was on>
export async function startLogin(req: Request, res: Response): Promise<void> {
  const state = randomBytes(32).toString('base64url');
  const codeVerifier = randomBytes(32).toString('base64url');
  const returnTo = typeof req.query.returnTo === 'string' ? req.query.returnTo : undefined;

  await pendingLogins.save(state, { codeVerifier, returnTo }, PENDING_LOGIN_TTL_SECONDS);
  res.cookie(STATE_COOKIE, state, cookieOptions('/auth', PENDING_LOGIN_TTL_SECONDS));
  res.redirect(
    identityProvider.authorizeUrl({
      state,
      redirectUri: callbackUrl,
      codeChallenge: createHash('sha256').update(codeVerifier).digest('base64url'),
    }),
  );
}

// GET /auth/callback?code=...&state=...
export async function handleCallback(req: Request, res: Response): Promise<void> {
  const { code, state } = req.query;
  const expectedState: unknown = req.cookies?.[STATE_COOKIE];
  res.clearCookie(STATE_COOKIE, { path: '/auth' });

  if (
    typeof code !== 'string' ||
    typeof state !== 'string' ||
    typeof expectedState !== 'string' ||
    !sameToken(state, expectedState)
  ) {
    res.status(400).send('Sign-in could not be completed. Please start again.');
    return;
  }

  const pending = await pendingLogins.take(state);
  if (!pending) {
    res.status(400).send('This sign-in attempt has expired. Please start again.');
    return;
  }

  let identity: ProviderIdentity;
  try {
    identity = await identityProvider.exchangeCode({
      code,
      codeVerifier: pending.codeVerifier,
      redirectUri: callbackUrl,
    });
  } catch {
    res.status(502).send('We could not confirm your sign-in with the provider. Please try again.');
    return;
  }

  const sessionId = await sessions.create(identity, SESSION_TTL_SECONDS);
  res.cookie(SESSION_COOKIE, sessionId, cookieOptions('/', SESSION_TTL_SECONDS));
  res.redirect(resolveReturnTo(pending.returnTo));
}
```

`new URL` with no base throws on `/invoices` and `//attacker.example`, so both still fall back to the dashboard; callers send absolute URLs. The `try`/`catch` form runs on Node 20; `URL.parse`, which returns `null` instead of throwing, was added in v22.1.0.

Three deliberate details:

- **Origin alone is not enough.** `new URL('blob:https://app.ledgerly.example/5f3c').origin` is `https://app.ledgerly.example`, because a blob URL reports the origin of the URL inside it. The prefix test happened to reject that value, so an origin-only fix would accept something the flawed code refused. The scheme is checked as well. Either `http:` or `https:` will do, because origin equality already tells the two apart, and a development origin such as `http://localhost:3000` keeps working.
- **Credentials are refused.** `https://user:pw@app.ledgerly.example/x` has our origin, but userinfo has no business in a `Location` header. It falls back to the dashboard, as it did before.
- **The redirect uses `target.href`,** the parser's serialization, so the string judged and the string sent cannot differ. Visible effects: a bare origin gains a trailing slash, an explicit `:443` is dropped, and an uppercase host or leading whitespace, which the prefix test turned away, is now accepted and normalized. `config.appOrigin` must itself be a serialized origin (lowercase, no trailing slash).

The alternatives each have a catch:

- **`startsWith(config.appOrigin + '/')`.** The one-character patch closes every case above, because the slash ends the authority inside the prefix. It also rejects the bare origin and keeps the check textual: a second allowed origin, or a config value ending in a slash, reopens the question.
- **Relative paths only.** Accept `/invoices/42` and prepend the origin. A good design, but the usual check, "starts with `/` but not `//`", is wrong. For `http` and `https` the parser treats a backslash as a slash, so `/\attacker.example` resolved against the app origin has the origin `https://attacker.example`; tabs and newlines are stripped by the URL parser, so a tab between two slashes parses the same way. Express happens to percent-encode the tab in `Location` and sends the backslash as it is; a check should depend on neither. Resolve with `new URL(returnTo, config.appOrigin)` and compare here too.
- **Nothing URL-shaped from the client.** Send a route key the server maps to a path. Nothing is left to validate, but arbitrary deep links are lost.

One residual holds for every origin-based check: any path on the site is allowed, including an endpoint that itself redirects or has side effects on GET.

### Takeaways
- Find the redirect sinks first and trace each argument back to its source. A hop through a store or a cookie does not change who wrote the value.
- Ask what a check compares. Prefix, suffix and substring tests on a URL compare characters; the browser acts on parsed components.
- Require a web scheme, compare the parsed `origin` for equality, and redirect to the value you parsed, not the string you received.
- Test a fix against inputs the old code rejected as well as the ones it accepted: a longer hostname, `@`, another port, `//`, a backslash, `blob:`.

### Go deeper
- OWASP Cheat Sheet Series, "Unvalidated Redirects and Forwards Cheat Sheet".
- CWE-601: URL Redirection to Untrusted Site ('Open Redirect').
- WHATWG URL Standard, the "URL parsing" section, for how userinfo, backslashes and stripped whitespace are handled.
