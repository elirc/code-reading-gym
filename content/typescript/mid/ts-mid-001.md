---
id: ts-mid-001
title: Conversation mute settings
headline: A mixed && and || lets a stale expiry override the mute switch
lang: typescript
level: mid
kind: bug
topic: logic
tags: [operator-precedence, boolean-logic, stale-state, notifications]
smells: []
refactorings: []
bug_class: short-circuit-mistake
domain: chat
context: Per-conversation mute state in a chat client. The notification service calls `shouldNotify` for every incoming message, and the settings sheet calls `mute` and `unmute`.
est_minutes: 6
---

## Code

```typescript
export interface MuteState {
  muted: boolean;
  /** Epoch ms when the mute lapses; null means until the user turns it off. Meaningless while `muted` is false. */
  mutedUntil: number | null;
}

export interface IncomingMessage {
  conversationId: string;
  senderId: string;
  mentionsMe: boolean;
}

export function mute(now: number, durationMs: number | null): MuteState {
  return { muted: true, mutedUntil: durationMs === null ? null : now + durationMs };
}

export function unmute(state: MuteState): MuteState {
  return { ...state, muted: false };
}

export function isMuted(state: MuteState, now: number): boolean {
  const until = state.mutedUntil;
  return state.muted && until === null || until !== null && until > now;
}

export function shouldNotify(state: MuteState, message: IncomingMessage, now: number): boolean {
  if (message.mentionsMe) return true;
  return !isMuted(state, now);
}
```

## Questions

### Q1 mcq
At 09:00 a user mutes a conversation for 8 hours. At 10:00 they unmute it. At 11:00 a message arrives that does not mention them. What does `shouldNotify` return?
- [ ] `true`: `state.muted` is `false`, so the `&&` on line 23 short-circuits the whole expression to `false` and `isMuted` returns `false`
- [x] `false`: `state.muted` only guards `until === null`, and the 17:00 expiry is still in the future, so `isMuted` returns `true`
- [ ] `true`: `unmute` resets the state, so `mutedUntil` is `null` again
- [ ] `false`: line 27 only notifies for mentions
> `unmute` (line 18) copies the state and flips `muted`, so `mutedUntil` still holds 17:00. On line 23, `&&` binds tighter than `||`: the expression is `(muted && until === null) || (until !== null && until > now)`. The left side is `false`, but the right side never looks at `muted` and is `true` until 17:00.

### Q2 line
Which line makes a conversation the user has unmuted still count as muted?
answer: 23
> Line 23 reads as "muted, and either indefinite or not yet expired", but it parses as "muted indefinitely, or has an expiry in the future". The second alternative ignores the `muted` flag entirely.

### Q3 short
A teammate proposes fixing the report by changing `unmute` to also set `mutedUntil: null`, leaving line 23 alone. What does that fix, and what does it leave broken?
answer: New unmutes would work, but any state already stored with muted false and a future mutedUntil still reads as muted, and so does any other writer that follows the documented contract. The predicate has to honor the flag.
> The comment on line 3 says `mutedUntil` is meaningless while `muted` is false, so `{ muted: false, mutedUntil: <future> }` is a legal state that `isMuted` must answer correctly. Clearing the field in `unmute` is reasonable tidying, but it repairs one producer of that state and leaves the reader wrong.

## Review

- L23 | bug | `&&` binds tighter than `||`, so this is `(state.muted && until === null) || (until !== null && until > now)`. The right-hand alternative never checks `state.muted`, so after `unmute` a timed mute stays in force until its old expiry. The flag should guard both cases: `state.muted && (until === null || until > now)`.
- L18 | question | This keeps the old `mutedUntil` on an unmuted state. The comment on line 3 allows that, and it is what exposes line 23. Do we want to clear it here as well, so stored states are easier to read in a debugger? That would be tidying only: line 23 still needs the fix, because states already saved have the stale value.
- L23 | nit | Even once it is correct, mixing `&&` and `||` without parentheses makes every reader re-derive the precedence. Turn on ESLint's `no-mixed-operators` (or let Prettier add the parentheses) so the grouping is always on the page.
- L3-4 | design | `muted: false` with a non-null `mutedUntil` is representable but meaningless, and the comment is the only thing saying so. A union such as `{ kind: 'off' } | { kind: 'indefinite' } | { kind: 'until'; at: number }` would make that state impossible to construct. Worth a follow-up; it changes the stored shape, so not in the bug fix.
- L13-24 | praise | `now` is a parameter everywhere, never `Date.now()` inside. That is why this bug can be reproduced in a three-line test with no fake timers.
- L27 | question | Mentions bypass the mute. Is that the intended product rule for an indefinite mute too? If so, a short comment naming the rule would stop someone "fixing" it later.

## Write-up

### Verdict
This module holds the mute state for a chat conversation and answers one question for the notification service: should this message make noise? The predicate on line 23 mixes `&&` and `||` without parentheses, so the `muted` flag guards only the indefinite case, and a user who unmutes a timed mute stays muted until the old expiry passes.

### What to notice
Start from the data, because that is where the rules are stated. `MuteState` has two fields, and the comment on line 3 gives the contract: `mutedUntil` means nothing while `muted` is false. That sentence tells you what the reader of the state must do, which is to check the flag before it looks at the timestamp, in every case.

Then go to the one function that reads both fields. A return statement with `&&` and `||` on the same line and no parentheses is a place to stop and group the expression by hand, however obvious it looks. `&&` binds tighter, so line 23 is:

```typescript
(state.muted && until === null) || (until !== null && until > now)
```

Now check each alternative against the contract. The left one tests the flag. The right one does not mention `state.muted` at all, so it reads a field the contract says may be garbage.

The last step is to ask whether that state can occur. Look at the writers: `unmute` on line 18 spreads the old state and flips the flag, so every unmuted timed mute is exactly `{ muted: false, mutedUntil: <future> }`. The broken input is the ordinary result of tapping "Unmute".

What makes this easy to miss is that the code looks more careful than average. The `until !== null &&` guard is there because the compiler demands it before `until > now`, and it gives the right-hand side the look of a complete, deliberate case. The type checker is satisfied, and the three states a developer tries first (never muted, muted indefinitely, muted with a timer running) all return the right answer.

### Why it matters
The failure is silent and lands on the user. Someone mutes a busy channel for eight hours, changes their mind an hour later, sees the toggle switch off, and then receives no notifications for the next seven hours. Nothing throws and nothing is logged. The bug report will say "notifications are unreliable", and it will not reproduce for whoever tests with an indefinite mute or waits past the expiry, because both of those paths work.

Mentions still get through on line 27, which hides the problem further: the user sees some notifications from the conversation and concludes that the rest were never sent.

### Fixed version
One line changes: the flag now guards both alternatives. The `until !== null` guard goes away because, inside the parentheses, TypeScript narrows `until` to `number` on the right of `until === null ||`. Nothing else is touched; `unmute` still leaves the old timestamp in place, as the contract allows.

```typescript
export interface MuteState {
  muted: boolean;
  /** Epoch ms when the mute lapses; null means until the user turns it off. Meaningless while `muted` is false. */
  mutedUntil: number | null;
}

export interface IncomingMessage {
  conversationId: string;
  senderId: string;
  mentionsMe: boolean;
}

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
- When `&&` and `||` share an expression with no parentheses, group it yourself before reading on: `a && b || c` is `(a && b) || c`.
- After grouping, check that every `||` alternative tests the guard you expect. A flag that appears in only one alternative protects only that one.
- A null check added to satisfy the compiler proves the access is safe. It says nothing about whether the branch is right.
- For any predicate over two fields, find the combination the type allows and the comments call meaningless, then look for the writer that produces it.

### Go deeper
- MDN Web Docs, "Operator precedence" (the table rows for logical AND and logical OR).
- ESLint rule `no-mixed-operators`, now maintained in ESLint Stylistic.
- Prettier docs, "Rationale", for why a formatter adds clarifying parentheses.
