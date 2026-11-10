// Bug harness: on `original` the unmute tests fail by assertion; on `improved` everything passes.
// The remaining tests pin the cases that were already right, so the fix cannot regress them.
import { describe, expect, it } from 'vitest';
import { loadTarget } from '../../_lib/target';

const mod = await loadTarget<typeof import('./original')>(import.meta.url);
const { mute, unmute, isMuted, shouldNotify } = mod;

const HOUR = 60 * 60 * 1000;
const T0 = Date.UTC(2025, 2, 10, 9, 0, 0);

const plain = { conversationId: 'c_42', senderId: 'u_7', mentionsMe: false };
const mention = { ...plain, mentionsMe: true };

describe('unmuting a timed mute (the bug)', () => {
  it('is no longer muted once the user unmutes, even though the old expiry is in the future', () => {
    const state = unmute(mute(T0, 8 * HOUR));
    expect(state).toEqual({ muted: false, mutedUntil: T0 + 8 * HOUR });
    expect(isMuted(state, T0 + 2 * HOUR)).toBe(false);
  });

  it('notifies for ordinary messages after unmute', () => {
    const state = unmute(mute(T0, 8 * HOUR));
    expect(shouldNotify(state, plain, T0 + 2 * HOUR)).toBe(true);
  });

  it('honors the flag for a stored state with muted false and a future timestamp', () => {
    expect(isMuted({ muted: false, mutedUntil: T0 + HOUR }, T0)).toBe(false);
  });
});

describe('behavior that was already right', () => {
  it('a never-muted conversation is not muted', () => {
    const state = { muted: false, mutedUntil: null };
    expect(isMuted(state, T0)).toBe(false);
    expect(shouldNotify(state, plain, T0)).toBe(true);
  });

  it('an indefinite mute stays muted', () => {
    const state = mute(T0, null);
    expect(state).toEqual({ muted: true, mutedUntil: null });
    expect(isMuted(state, T0)).toBe(true);
    expect(isMuted(state, T0 + 10_000 * HOUR)).toBe(true);
    expect(shouldNotify(state, plain, T0 + HOUR)).toBe(false);
  });

  it('a timed mute is muted until its expiry and lapses exactly at it', () => {
    const state = mute(T0, HOUR);
    expect(state).toEqual({ muted: true, mutedUntil: T0 + HOUR });
    expect(isMuted(state, T0)).toBe(true);
    expect(isMuted(state, T0 + HOUR - 1)).toBe(true);
    expect(isMuted(state, T0 + HOUR)).toBe(false);
    expect(isMuted(state, T0 + HOUR + 1)).toBe(false);
    expect(shouldNotify(state, plain, T0 + HOUR - 1)).toBe(false);
    expect(shouldNotify(state, plain, T0 + HOUR)).toBe(true);
  });

  it('unmuting an indefinite mute takes effect', () => {
    const state = unmute(mute(T0, null));
    expect(isMuted(state, T0 + HOUR)).toBe(false);
  });

  it('unmuting after the timer has already run out stays unmuted', () => {
    const state = unmute(mute(T0, HOUR));
    expect(isMuted(state, T0 + 2 * HOUR)).toBe(false);
  });

  it('unmute does not mutate its argument', () => {
    const before = mute(T0, HOUR);
    unmute(before);
    expect(before).toEqual({ muted: true, mutedUntil: T0 + HOUR });
  });

  it('mentions notify regardless of mute state', () => {
    expect(shouldNotify(mute(T0, null), mention, T0)).toBe(true);
    expect(shouldNotify(mute(T0, HOUR), mention, T0)).toBe(true);
    expect(shouldNotify(unmute(mute(T0, HOUR)), mention, T0)).toBe(true);
  });
});
