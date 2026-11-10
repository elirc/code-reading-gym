// Drives the two exported handlers with minimal fake req/res objects: startLogin with a returnTo
// query value, then handleCallback with the state cookie the first call set. No sockets, no network;
// the OAuth client and both stores are the in-memory stubs beside this file. Every hostile-shaped
// value points at a reserved `.example` name.
//
// Fails on the original for the three returnTo values that merely begin with the app origin
// (longer hostname, userinfo `@`, other port). Passes on the fix, and pins that genuine same-origin
// return URLs, the fallback, and the state checks behave the same on both targets.
import type { Request, Response } from 'express';
import { describe, expect, it } from 'vitest';
import { loadTarget } from '../../_lib/target';
import { VALID_CODE } from './identityProvider';
import { createdSessions } from './sessionStore';

const mod = await loadTarget<typeof import('./original')>(import.meta.url);

const APP = 'https://app.ledgerly.example';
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

describe('login start', () => {
  it('sends the browser to the provider with the state it stored in the cookie', async () => {
    const { res, seen } = fakeResponse();
    await mod.startLogin(fakeRequest({ returnTo: `${APP}/invoices` }), res);

    const cookie = seen.cookies.get(STATE_COOKIE);
    expect(cookie?.options).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax' });
    const target = new URL(seen.redirectedTo ?? '');
    expect(target.origin).toBe('https://id.provider.example');
    expect(target.searchParams.get('state')).toBe(cookie?.value);
    expect(target.searchParams.get('redirect_uri')).toBe(`${APP}/auth/callback`);
  });
});

describe('callback: legitimate return URLs still work', () => {
  it.each([
    `${APP}/invoices/42?tab=history#notes`,
    `${APP}/settings/team`,
    `${APP}/`,
  ])('returns the user to %s', async (returnTo) => {
    const seen = await signInWith(returnTo);
    expect(seen.redirectedTo).toBe(returnTo);
  });

  it('creates a session and sets a hardened session cookie', async () => {
    const seen = await signInWith(`${APP}/invoices`);
    const cookie = seen.cookies.get(SESSION_COOKIE);
    expect(cookie).toBeDefined();
    expect(createdSessions.get(cookie!.value)).toEqual({ subject: 'user-1842', email: 'dana@ledgerly.example' });
    expect(cookie!.options).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
    expect(seen.cleared).toContain(STATE_COOKIE);
  });

  it('falls back to the dashboard when no returnTo was given', async () => {
    expect((await signInWith()).redirectedTo).toBe(HOME);
  });
});

describe('callback: return URLs that must not be followed', () => {
  it.each([
    ['an unrelated site', 'https://attacker.example/invoices'],
    ['a scheme-relative URL', '//attacker.example/invoices'],
    ['a bare path (callers send absolute URLs)', '/invoices'],
    ['a non-string query value', ['https://attacker.example/', `${APP}/invoices`]],
    ['an over-long value', `${APP}/${'a'.repeat(2100)}`],
  ])('falls back to the dashboard for %s', async (_label, returnTo) => {
    expect((await signInWith(returnTo)).redirectedTo).toBe(HOME);
  });

  // The three below begin with the app origin, character for character, and name a different origin.
  it('does not follow a longer hostname that starts with the app host', async () => {
    const seen = await signInWith('https://app.ledgerly.example.attacker.example/invoices');
    expect(seen.redirectedTo).toBe(HOME);
  });

  it('does not follow a URL that uses the app host as userinfo', async () => {
    const seen = await signInWith('https://app.ledgerly.example@attacker.example/invoices');
    expect(seen.redirectedTo).toBe(HOME);
  });

  it('does not follow the app host on another port', async () => {
    const seen = await signInWith('https://app.ledgerly.example:8443/invoices');
    expect(seen.redirectedTo).toBe(HOME);
  });

  it('whatever it decides, the redirect target is always on the app origin', async () => {
    const candidates = [
      'https://app.ledgerly.example.attacker.example/',
      'https://app.ledgerly.example@attacker.example/',
      'https://app.ledgerly.example%2eattacker.example/',
      `${APP}/invoices`,
    ];
    for (const returnTo of candidates) {
      const seen = await signInWith(returnTo);
      expect(new URL(seen.redirectedTo ?? '').origin, returnTo).toBe(APP);
    }
  });
});

describe('callback: state handling is unchanged', () => {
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
    expect(first.seen.redirectedTo).toBe(`${APP}/invoices`);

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
