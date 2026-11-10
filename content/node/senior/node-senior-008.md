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
context: Express 5 route handlers for "Sign in with SSO" in an invoicing app, mounted behind cookie-parser. The SPA sends its current absolute URL as returnTo; config.appOrigin is https://app.ledgerly.example in production.
est_minutes: 9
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

function cookieOptions(path: string, maxAgeSeconds: number) {
  return { httpOnly: true, secure: true, sameSite: 'lax' as const, path, maxAge: maxAgeSeconds * 1000 };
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
`config.appOrigin` is `https://app.ledgerly.example`. A user follows a login link carrying one of these `returnTo` values and signs in successfully. For which values does line 85 send the browser to a host other than `app.ledgerly.example`?
- [ ] `https://app.ledgerly.example/invoices/42?tab=history`
- [x] `https://app.ledgerly.example.attacker.example/invoices`
- [ ] `https://attacker.example/?next=https://app.ledgerly.example/`
- [x] `https://app.ledgerly.example@attacker.example/invoices`
- [ ] `//attacker.example/invoices`
> Line 29 asks one thing: do the first 28 characters equal the origin string. The second value continues the hostname past those characters, so the host is `app.ledgerly.example.attacker.example`. The fourth follows them with `@`, which turns everything before it into userinfo and makes `attacker.example` the host. The third and fifth are the shapes people expect to be dangerous, but neither starts with the origin, so both fall back to the dashboard.

### Q2 line
Which line makes the decision that lets a foreign host through?
answer: 29
> Line 85 is where the redirect is sent and line 36 is where the value enters, but line 29 is the only place the value is judged. It compares characters, and the origin string ends in the middle of the URL's authority, before anything has said the hostname is finished.

### Q3 mcq
A reviewer proposes replacing line 29 with a check that `new URL(returnTo).hostname.endsWith('ledgerly.example')`. Which value would that version still redirect off-site?
- [ ] `https://app.ledgerly.example.attacker.example/dashboard`
- [x] `https://attacker-ledgerly.example/dashboard`
- [ ] `https://app.ledgerly.example@attacker.example/dashboard`
- [ ] `https://attacker.example/app.ledgerly.example`
> Parsing fixes the first, third and fourth: their hostnames are `app.ledgerly.example.attacker.example`, `attacker.example` and `attacker.example`. But a suffix test on the hostname is the same mistake from the other end. `attacker-ledgerly.example` is a separate registrable name that anyone can buy, and it ends with the expected text. The proposal also ignores scheme and port. Compare the whole `origin`, or at minimum require the hostname to equal the name or end with `.` plus the name.

## Review

- L29 | security | `startsWith(config.appOrigin)` checks characters, not the host. `https://app.ledgerly.example.attacker.example/` and `https://app.ledgerly.example@attacker.example/` both pass and both leave the site; the same host on any other port passes too. Parse the value and compare `origin` for equality, then redirect to the parsed `href`.
- L36-38 | design | `returnTo` is stored exactly as received and judged only at line 85. Checking at the sink is the right place for the decision, but it means the pending-login store holds caller-chosen text for ten minutes and the length cap on line 28 applies after storage. Run the same resolver here as well and store its result, keeping the one at the sink.
- L21-25 | praise | Constant-time comparison done properly: `timingSafeEqual` throws on buffers of different length, and the length check in front of it prevents that.
- L53-66 | praise | The state cookie is cleared on every path, the query state must match it, and `take` consumes the pending login, so a state works once and only in the browser that started the flow. Keeping the PKCE verifier server-side with it is a good touch.
- L78-81 | nit | The catch discards the error and answers 502 for everything. A replayed or expired code (`invalid_grant`) is a 400 for the user and not a provider outage, and neither case is logged. Log the failure and separate the provider's 4xx answers from timeouts.
- L83-84 | praise | A new session ID is minted after authentication, so a pre-login identifier cannot be carried over, and the cookie is `httpOnly`, `secure` and `sameSite: 'lax'`.

## Write-up

### Verdict
These are the two handlers of an authorization-code login: one starts the flow, the other verifies state, exchanges the code, creates a session and sends the user back to where they were. The OAuth exchange itself is done well, but the return URL is approved by a string prefix test, so anyone who can get a user to follow a login link chooses the site that user lands on after a real sign-in.

### What to notice
Start at the sinks. A redirect is only as safe as the string handed to it, and there are two: line 40 and line 85. Line 40 sends a URL built by the provider client from values the server picked. Line 85 sends `resolveReturnTo(pending.returnTo)`, so trace that backwards: `pending` comes out of the store on line 65, it was written on line 38, and the value came from `req.query.returnTo` on line 36.

Two things on that path look like protection and are not. The value spends ten minutes in a server-side store, which can make it feel like server data; storage does not change who wrote it. And the state check on lines 55 to 59 is solid, but it proves that this browser started this flow. It says nothing about who composed the link that started it.

That leaves line 29 as the only judgment the value ever receives, so ask what it compares. It compares characters. The browser will not: it parses the string into scheme, userinfo, host, port and path, and goes to the host. The origin string `https://app.ledgerly.example` stops partway through the authority, with nothing after it to say the hostname has ended. So the next characters can keep going. `.attacker.example` extends the hostname. `@attacker.example` reclassifies everything before it as a username. `:8443` picks a different port. Node's `URL` class, which follows the same WHATWG rules browsers do, reports the origins of those three as `https://app.ledgerly.example.attacker.example`, `https://attacker.example` and `https://app.ledgerly.example:8443`.

Whenever validation is `startsWith`, `endsWith` or `includes` on a URL, check whether the match can stop or start inside a component.

### Why it matters
The link the victim clicks really is on the product's domain: `https://app.ledgerly.example/auth/login?returnTo=…`. They authenticate with the real identity provider, with their password manager and second factor behaving normally. Only then are they moved to a page the attacker controls, whose address begins with the product's hostname. A "your session expired, sign in again" form at that moment is far more convincing than a cold phishing email, because every check the user has been taught to make has already passed.

It is worth being exact about the limit, too. Nothing secret travels with this redirect: the session cookie is host-only and the authorization code was already spent. The damage is borrowed trust, not a stolen token.

### Fixed version
Only `resolveReturnTo` changes. It parses the value and compares the whole origin for equality.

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

function cookieOptions(path: string, maxAgeSeconds: number) {
  return { httpOnly: true, secure: true, sameSite: 'lax' as const, path, maxAge: maxAgeSeconds * 1000 };
}

function sameToken(received: string, expected: string): boolean {
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function resolveReturnTo(returnTo: string | undefined): string {
  if (!returnTo || returnTo.length > MAX_RETURN_TO_LENGTH) return homeUrl;
  const target = URL.parse(returnTo);
  return target?.origin === config.appOrigin ? target.href : homeUrl;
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

`URL.parse` returns `null` for input that is not a URL where `new URL` would throw; it exists in current Node 22 releases, and on an older runtime a `try`/`catch` around `new URL` does the same job. No base is passed, so `/invoices` and `//attacker.example` do not parse and fall back to the dashboard. That matches today's callers, which send absolute URLs.

Two deliberate details. The redirect uses `target.href`, the parser's own serialization, so the string that was judged and the string that is sent cannot differ. As a result a bare origin comes back with a trailing slash, and spellings of our own origin that the prefix test turned away, such as an uppercase host or an explicit `:443`, are now accepted and normalized. And `config.appOrigin` must itself be a serialized origin (lowercase, no trailing slash), because `origin` is compared with `===`.

The alternatives each have a catch:

- **`startsWith(config.appOrigin + '/')`.** The one-character patch does close these three cases, because the slash ends the authority inside the prefix. It also rejects the bare origin, and it keeps the team reasoning about URLs as text: the next edit (a second allowed origin, a config value that already ends in a slash) reopens the question.
- **Relative paths only.** Accept `/invoices/42` and prepend the origin yourself. This is a good design, and the usual check, "starts with `/` but not `//`", is wrong. For `http` and `https` URLs the parser treats a backslash as a slash, so `/\attacker.example` resolved against the app origin has the origin `https://attacker.example`; tabs and newlines are stripped before parsing, so a tab between two slashes does the same. Resolve with `new URL(returnTo, config.appOrigin)` and compare `origin` here too.
- **Nothing URL-shaped from the client.** Send a route key that the server maps to a path, or have the server record the page when it answers 401. Nothing is left to validate, at the cost of arbitrary deep links.

One residual holds for every origin-based check: any path on the site is allowed, including an endpoint that itself redirects or has side effects on GET. Keep those off GET.

### Takeaways
- Find the redirect sinks first and trace each argument back to its source. A hop through a store or a cookie does not change who wrote the value.
- Ask what a check compares. Prefix, suffix and substring tests on a URL compare characters; the browser acts on parsed components.
- Compare the parsed `origin` for equality, and redirect to the value you parsed, not the string you received.
- Test a URL validator with hostile shapes: a longer hostname, `@`, another port, `//`, a backslash.

### Go deeper
- OWASP Cheat Sheet Series, "Unvalidated Redirects and Forwards Cheat Sheet".
- CWE-601: URL Redirection to Untrusted Site ('Open Redirect').
- WHATWG URL Standard, the "URL parsing" section, for how userinfo, backslashes and stripped whitespace are handled.
