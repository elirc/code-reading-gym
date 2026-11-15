---
id: ts-mid-001
title: Conversation mute settings
headline: The mute flag guards one side of an || and a stale expiry wins the other
lang: typescript
level: mid
kind: bug
topic: logic
tags: [boolean-logic, unguarded-alternative, stale-state]
smells: []
refactorings: []
bug_class: boolean-operator-mistake
domain: chat
context: Per-conversation mute state in a chat client. The notification service calls `shouldNotify` for every incoming message, and the settings sheet calls `mute` and `unmute`.
est_minutes: 6
notice_first: L1-5
---

## Code

```typescript
export interface MuteState {
  muted: boolean;
  /** Epoch ms when the mute lapses; null means no expiry. Meaningless while `muted` is false. */
  mutedUntil: number | null;
}

export interface IncomingMessage {
  conversationId: string;
  senderId: string;
  /** Set by the server when the message @-mentions the current user. */
  mentionsMe: boolean;
}

/** A null `durationMs` mutes until the user turns it off. */
export function mute(now: number, durationMs: number | null): MuteState {
  return { muted: true, mutedUntil: durationMs === null ? null : now + durationMs };
}

export function unmute(state: MuteState): MuteState {
  return { ...state, muted: false };
}

export function isMuted(state: MuteState, now: number): boolean {
  const until = state.mutedUntil;
  return (state.muted && until === null) || (until !== null && until > now);
}

export function shouldNotify(state: MuteState, message: IncomingMessage, now: number): boolean {
  if (message.mentionsMe) return true;
  return !isMuted(state, now);
}
```

## Questions

### Q1 mcq
At 09:00 a user mutes a conversation for 8 hours. At 10:00 they unmute it. From 11:00 on, messages arrive that do not mention them. What does `shouldNotify` return for those messages?
- [ ] `true` for every one of them, from 11:00 on
  why: Assumes `unmute` resets the state, so the old expiry no longer matters.
- [x] `false` until 17:00, then `true` from then on
  why: The right-hand alternative ignores `muted` and holds until the old expiry passes.
- [ ] `false` for every one of them, until the user mutes and unmutes again
  why: Treats the stale expiry as permanent, missing that `until > now` turns false at 17:00.
> `unmute` copies the state and flips `muted`, so `mutedUntil` still holds 17:00. In `isMuted` the left alternative is `false` because `muted` is `false`, so `||` goes on to evaluate the right one. That alternative never looks at `muted`; it is `true` until 17:00, so `isMuted` returns `true` and no notification is sent. At 17:00 `until > now` turns false, both alternatives are false, and notifications resume on their own, which is why the bug looks intermittent.

### Q2 line
In the 11:00 case from Q1, which line computes the muted or not-muted answer that `shouldNotify` acts on?
answer: 25
> Line 30 only negates what `isMuted` returns, and line 24 only reads a field; the answer is computed on line 25. Line 25 is meant to say "muted, and either indefinite or not yet expired". What it says is "muted indefinitely, or has an expiry in the future". The second alternative ignores the `muted` flag entirely.

### Q3 short
A teammate proposes changing `unmute` to also set `mutedUntil: null`, and changing nothing else. For which states would `isMuted` answer differently afterwards, and for which would it answer the same as today?
answer: Only states that come out of the new unmute answer differently: they read as not muted. The contract on line 3 still allows muted false with a future mutedUntil, and any such state from another writer, or one built before the change, gets the same answer as today, which is muted. The predicate has to honor the flag.
point: States made by the new `unmute` would read as not muted.
point: A state with `muted: false` and a future `mutedUntil` from any other writer still reads as muted.
point: So the predicate itself must check the flag; clearing the field fixes only one producer.
> The comment on line 3 says `mutedUntil` is meaningless while `muted` is false, so `{ muted: false, mutedUntil: <future> }` is a legal state that `isMuted` must answer correctly. Clearing the field in `unmute` is reasonable tidying, but it repairs one producer of that state and leaves the reader wrong.

## Review

- L25 | bug | The right-hand alternative, `until !== null && until > now`, never checks `state.muted`, so after `unmute` a timed mute stays in force until its old expiry. The flag should guard both cases: `state.muted && (until === null || until > now)`.
- L20 | question | This keeps the old `mutedUntil` on an unmuted state. The comment on line 3 allows that, and it is what exposes line 25. Do we want to clear it here as well, so an unmuted state is easier to read in a debugger? That would be tidying only: line 25 still needs the fix, because the contract lets any other writer hand it the same state.
- L3-4 | design | `muted: false` with a non-null `mutedUntil` is representable but meaningless, and the comment is the only thing saying so. A union such as `{ kind: 'off' } | { kind: 'indefinite' } | { kind: 'until'; at: number }` would make that state impossible to construct. Worth a follow-up; it changes the shape every caller builds and reads, so not in the bug fix.
- L15-30 | praise | `now` is a parameter everywhere, never `Date.now()` inside. That is why this bug can be reproduced in a three-line test with no fake timers.
- L29 | question | Mentions bypass the mute. Is that the intended product rule for an indefinite mute too? If so, a short comment naming the rule would stop someone "fixing" it later.

## Write-up

### What to notice
Start from the data, because that is where the rules are stated. `MuteState` has two fields, and the comment on line 3 gives the contract: `mutedUntil` means nothing while `muted` is false. That sentence tells you what any reader of the state must do, which is to check the flag before it looks at the timestamp, in every case.

Then go to the one function that reads both fields. Line 25 is an `||` of two parenthesized cases, and it reads naturally as "muted for good, or the timer is still running". Do not accept the sentence; take each alternative alone and ask what it requires to be true.

```typescript
state.muted && until === null; // flag on, no expiry
until !== null && until > now; // an expiry in the future
```

The first tests the flag. The second does not mention `state.muted` at all, so it reads a field the contract says may be garbage. With `||`, one alternative being true is enough, so whatever guard you care about has to appear in each of them or outside the whole expression.

The last step is to ask whether the unguarded state can occur. Look at the writers: `unmute` on line 20 spreads the old state and flips the flag, so every unmuted timed mute is exactly `{ muted: false, mutedUntil: <future> }`. The broken input is the ordinary result of tapping "Unmute".

What makes this easy to miss is that the code looks more careful than average. The `until !== null &&` guard is there because the compiler demands it before `until > now`, and it gives the right-hand side the look of a complete, deliberate case. The type checker is satisfied, and the three states a developer tries first (never muted, muted indefinitely, muted with a timer running) all return the right answer.

### Why it matters
The failure is silent and lands on the user. Someone mutes a busy channel for eight hours, changes their mind an hour later, sees the toggle switch off, and then receives no notifications for the next seven hours. Nothing throws and nothing is logged. The bug report will say "notifications are unreliable", and it will not reproduce for whoever tests with an indefinite mute or waits past the expiry, because both of those paths work.

Mentions still get through on line 29, which hides the problem further: the user sees some notifications from the conversation and concludes that the rest were never sent.

### Fixed version
One line changes: the flag moves outside, so it guards both alternatives. The `until !== null` check goes away because TypeScript narrows `until` to `number` on the right of `until === null ||`. Nothing else is touched; `unmute` still leaves the old timestamp in place, as the contract allows.

```typescript
export interface MuteState {
  muted: boolean;
  /** Epoch ms when the mute lapses; null means no expiry. Meaningless while `muted` is false. */
  mutedUntil: number | null;
}

export interface IncomingMessage {
  conversationId: string;
  senderId: string;
  /** Set by the server when the message @-mentions the current user. */
  mentionsMe: boolean;
}

/** A null `durationMs` mutes until the user turns it off. */
export function mute(now: number, durationMs: number | null): MuteState {
  return { muted: true, mutedUntil: durationMs === null ? null : now + durationMs };
}

export function unmute(state: MuteState): MuteState {
  return { ...state, muted: false };
}

export function isMuted(state: MuteState, now: number): boolean {
  const until = state.mutedUntil;
  return state.muted && (until === null || until > now);
}

export function shouldNotify(state: MuteState, message: IncomingMessage, now: number): boolean {
  if (message.mentionsMe) return true;
  return !isMuted(state, now);
}
```

### Takeaways
- Read an `||` one alternative at a time. A guard that appears in only one alternative protects only that one.
- When a flag gates the meaning of another field, the flag check belongs outside the expression that reads the field: `flag && (caseA || caseB)`.
- A null check added to satisfy the compiler proves the access is safe. It says nothing about whether the branch is right.
- For any predicate over two fields, find the combination the type allows and the comments call meaningless, then look for the writer that produces it.

### Go deeper
- MDN Web Docs, "Logical OR (||)", on how each operand is evaluated on its own and the first truthy one decides the result.
- TypeScript Handbook, "Narrowing", including the section on discriminated unions.
