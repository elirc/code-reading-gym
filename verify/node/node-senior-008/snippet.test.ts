// Drives the two exported handlers with minimal fake req/res objects: startLogin with a returnTo
// query value, then handleCallback with the state cookie the first call set. No sockets, no network;
// the OAuth client and both stores are the in-memory stubs beside this file. Every hostile-shaped
// value points at a reserved `.example` name.
//
// The tests are in two groups, and the difference matters when judging another fix:
//
//   SECURITY PROPERTY  After sign-in the browser ends up on https://app.ledgerly.example, whatever
//                      returnTo said. The Location value is resolved the way a browser would resolve
//                      it (against the callback URL), then its scheme and origin are checked. Any
//                      correct fix passes these: absolute, path-only, or resolved against the origin.
//                      They are also meant to fail the plausible wrong fixes: a hostname suffix test,
//                      a host-only comparison, a blocklist of the character after the prefix, an
//                      origin comparison with no scheme check, a regex with unescaped dots, a
//                      "starts with / but not //" path check, and a substring test for the app host.
//                      The fake `redirect` records the raw string, where Express percent-encodes
//                      control characters in Location; `landing()` is therefore the stricter of the
//                      two for such values, which errs on the safe side.
//
//   PRODUCT CHOICES    What this particular fix does where more than one answer is safe: the exact
//                      redirect string, the dashboard as fallback, absolute URLs only, credentials
//                      refused. A different correct design may fail these. They are labelled.
//
// The original fails seven security tests: the six values that begin with the app origin character
// for character and name another origin, and the invariant sweep.
import type { Request, Response } from 'express';
import { describe, expect, it } from 'vitest';
import { loadTarget } from '../../_lib/target';
import { VALID_CODE } from './identityProvider';
import { createdSessions } from './sessionStore';

const mod = await loadTarget<typeof import('./original')>(import.meta.url);

const APP = 'https://app.ledgerly.example';
const CALLBACK = `${APP}/auth/callback`;
const HOME = `${APP}/dashboard`;
const STATE_COOKIE = 'ledgerly_oauth_state';
const SESSION_COOKIE = 'ledgerly_session';

interface Recorded {
  statusCode: number;
  body: string | undefined;
  redirectedTo: string | undefined;
  cookies: Map<string, { value: string; options: Record<string, unknown> }>;
  cleared: string[];
}

function fakeResponse(): { res: Response; seen: Recorded } {
  const seen: Recorded = { statusCode: 200, body: undefined, redirectedTo: undefined, cookies: new Map(), cleared: [] };
  const res = {
    status(code: number) {
      seen.statusCode = code;
      return res;
    },
    send(body: string) {
      seen.body = body;
      return res;
    },
    cookie(name: string, value: string, options: Record<string, unknown> = {}) {
      seen.cookies.set(name, { value, options });
      return res;
    },
    clearCookie(name: string) {
      seen.cleared.push(name);
      return res;
    },
    redirect(url: string) {
      seen.statusCode = 302;
      seen.redirectedTo = url;
    },
  };
  return { res: res as unknown as Response, seen };
}

function fakeRequest(query: Record<string, unknown>, cookies: Record<string, string> = {}): Request {
  return { query, cookies } as unknown as Request;
}

/** Runs startLogin and returns the state it issued (the cookie value, which is also in the provider URL). */
async function beginLogin(returnTo?: unknown): Promise<string> {
  const { res, seen } = fakeResponse();
  await mod.startLogin(fakeRequest(returnTo === undefined ? {} : { returnTo }), res);
  const state = seen.cookies.get(STATE_COOKIE)?.value;
  if (!state) throw new Error('test setup: startLogin did not set the state cookie');
  return state;
}

/** Full round trip for one returnTo value; returns what the callback did. */
async function signInWith(returnTo?: unknown): Promise<Recorded> {
  const state = await beginLogin(returnTo);
  const { res, seen } = fakeResponse();
  await mod.handleCallback(fakeRequest({ code: VALID_CODE, state }, { [STATE_COOKIE]: state }), res);
  return seen;
}

/** Where a browser goes for this Location value: resolved against the URL that answered with it. */
function landing(seen: Recorded): URL {
  expect(seen.redirectedTo, 'the callback should redirect').toBeTypeOf('string');
  return new URL(seen.redirectedTo ?? '', CALLBACK);
}

function expectOnSite(seen: Recorded, label: string): void {
  const target = landing(seen);
  expect(target.protocol, `${label}: scheme`).toBe('https:');
  expect(target.origin, `${label}: origin`).toBe(APP);
}

// Begin with the app origin, character for character, and name a different origin.
const PREFIX_LOOKALIKES: [string, string][] = [
  ['a longer hostname', 'https://app.ledgerly.example.attacker.example/invoices'],
  ['the app host as userinfo', 'https://app.ledgerly.example@attacker.example/invoices'],
  ['the app host on another port', 'https://app.ledgerly.example:8443/invoices'],
  ['a hyphen continuing the last label', 'https://app.ledgerly.example-attacker.example/invoices'],
  ['a letter continuing the last label', 'https://app.ledgerly.examples/invoices'],
  ['a percent-encoded dot continuing the hostname', 'https://app.ledgerly.example%2eattacker.example/invoices'],
];

// Do not begin with the app origin. The original falls back for all of these; a rewritten check
// must keep doing so. Each one defeats a specific wrong fix.
const OTHER_HOSTILE: [string, unknown][] = [
  ['an unrelated site', 'https://attacker.example/invoices'],
  ['a scheme-relative URL', '//attacker.example/invoices'],
  ['a look-alike name ending with the product name (hostname suffix test)', 'https://attacker-ledgerly.example/dashboard'],
  ['the app host over http (host-only comparison)', 'http://app.ledgerly.example/invoices'],
  ['a blob: URL whose origin is the app origin (origin-only comparison)', 'blob:https://app.ledgerly.example/5f3c'],
  ['a javascript: URL', 'javascript:void(0)'],
  ['a host that differs where the origin has a dot (unescaped regex)', 'https://appxledgerly.example/invoices'],
  ['a backslash path (naive relative-path check)', '/\\attacker.example/invoices'],
  ["the app origin inside another site's path (substring test)", 'https://attacker.example/app.ledgerly.example/'],
  [
    "the app origin inside another site's query (substring test)",
    'https://attacker.example/?next=https://app.ledgerly.example/',
  ],
  ['a non-string query value', ['https://attacker.example/', `${APP}/invoices`]],
];

describe('login start', () => {
  it('sends the browser to the provider with the state it stored in the cookie', async () => {
    const { res, seen } = fakeResponse();
    await mod.startLogin(fakeRequest({ returnTo: `${APP}/invoices` }), res);

    const cookie = seen.cookies.get(STATE_COOKIE);
    expect(cookie?.options).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax' });
    const target = new URL(seen.redirectedTo ?? '');
    expect(target.origin).toBe('https://id.provider.example');
    expect(target.searchParams.get('state')).toBe(cookie?.value);
    expect(target.searchParams.get('redirect_uri')).toBe(CALLBACK);
  });
});

describe('security property: the post-login redirect stays on https://app.ledgerly.example', () => {
  it.each(PREFIX_LOOKALIKES)('stays on-site for %s', async (label, returnTo) => {
    expectOnSite(await signInWith(returnTo), label);
  });

  it.each(OTHER_HOSTILE)('stays on-site for %s', async (label, returnTo) => {
    expectOnSite(await signInWith(returnTo), label);
  });

  it('stays on-site for every value in one sweep, legitimate ones included', async () => {
    const candidates: unknown[] = [
      ...PREFIX_LOOKALIKES.map(([, value]) => value),
      ...OTHER_HOSTILE.map(([, value]) => value),
      'https://app.ledgerly.example．attacker.example/',
      'https://user:pw@app.ledgerly.example/invoices',
      `${APP}/invoices`,
      undefined,
    ];
    for (const returnTo of candidates) {
      expectOnSite(await signInWith(returnTo), String(returnTo));
    }
  });
});

describe('legitimate return URLs still work', () => {
  it.each([
    `${APP}/invoices/42?tab=history#notes`,
    `${APP}/settings/team`,
    `${APP}/`,
  ])('returns the user to the same page for %s', async (returnTo) => {
    const want = new URL(returnTo);
    const got = landing(await signInWith(returnTo));
    expect(got.origin).toBe(APP);
    expect(got.pathname + got.search + got.hash).toBe(want.pathname + want.search + want.hash);
  });

  it('creates a session and sets a hardened session cookie', async () => {
    const seen = await signInWith(`${APP}/invoices`);
    const cookie = seen.cookies.get(SESSION_COOKIE);
    expect(cookie).toBeDefined();
    expect(createdSessions.get(cookie!.value)).toEqual({ subject: 'user-1842', email: 'dana@ledgerly.example' });
    expect(cookie!.options).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
    expect(seen.cleared).toContain(STATE_COOKIE);
  });
});

describe('product choices of this fix (safe either way; another correct design may differ)', () => {
  it('product choice: an already-normalized absolute URL is sent back unchanged', async () => {
    const returnTo = `${APP}/invoices/42?tab=history#notes`;
    expect((await signInWith(returnTo)).redirectedTo).toBe(returnTo);
  });

  it('product choice: with no returnTo the user lands on the dashboard', async () => {
    expect((await signInWith()).redirectedTo).toBe(HOME);
  });

  it.each([
    ['a rejected value', 'https://attacker.example/invoices'],
    ['a bare path, because callers send absolute URLs', '/invoices'],
    ['an over-long value', `${APP}/${'a'.repeat(2100)}`],
    ['a same-origin URL carrying credentials', 'https://user:pw@app.ledgerly.example/invoices'],
  ])('product choice: the fallback for %s is the dashboard', async (_label, returnTo) => {
    expect((await signInWith(returnTo)).redirectedTo).toBe(HOME);
  });
});

describe('state handling is unchanged', () => {
  it('rejects a state that does not match the cookie', async () => {
    const state = await beginLogin(`${APP}/invoices`);
    const { res, seen } = fakeResponse();
    await mod.handleCallback(fakeRequest({ code: VALID_CODE, state: 'forged-state' }, { [STATE_COOKIE]: state }), res);
    expect(seen.statusCode).toBe(400);
    expect(seen.redirectedTo).toBeUndefined();
    expect(seen.cookies.has(SESSION_COOKIE)).toBe(false);
  });

  it('rejects a callback without the state cookie', async () => {
    const state = await beginLogin(`${APP}/invoices`);
    const { res, seen } = fakeResponse();
    await mod.handleCallback(fakeRequest({ code: VALID_CODE, state }), res);
    expect(seen.statusCode).toBe(400);
    expect(seen.cookies.has(SESSION_COOKIE)).toBe(false);
  });

  it('accepts a state only once', async () => {
    const state = await beginLogin(`${APP}/invoices`);
    const first = fakeResponse();
    await mod.handleCallback(fakeRequest({ code: VALID_CODE, state }, { [STATE_COOKIE]: state }), first.res);
    expect(first.seen.statusCode).toBe(302);

    const replay = fakeResponse();
    await mod.handleCallback(fakeRequest({ code: VALID_CODE, state }, { [STATE_COOKIE]: state }), replay.res);
    expect(replay.seen.statusCode).toBe(400);
    expect(replay.seen.cookies.has(SESSION_COOKIE)).toBe(false);
  });

  it('answers 502 and creates no session when the code exchange fails', async () => {
    const state = await beginLogin(`${APP}/invoices`);
    const { res, seen } = fakeResponse();
    await mod.handleCallback(fakeRequest({ code: 'not-the-code', state }, { [STATE_COOKIE]: state }), res);
    expect(seen.statusCode).toBe(502);
    expect(seen.cookies.has(SESSION_COOKIE)).toBe(false);
  });
});
