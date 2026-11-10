Code Reading Gym — Build Spec & Agent Prompt
Nov 9, 2026 · @Eli RC
How to use this spec
Export this doc as Markdown and give it to a coding agent that can run parallel sub-agents, such as Claude Code. Open with: "Build the app described in this spec. Follow it exactly, use parallel helpers for content as Section 'Parallel generation plan' describes, and stop at each checkpoint for my review."
Everything below is written to that agent.
Mission
You are building Code Reading Gym, a web app where one engineer trains the skill of reading code. Each exercise is a snippet of 10 to 300 lines in Python, React, TypeScript or Node. Some contain a bug, some work but carry refactoring smells, and some are clean examples worth imitating. The learner reads the code with no hints, optionally answers questions, then reveals expert review comments and a full write-up.
The app is simple; the value is the library. Ship 300 snippets across three tracks (junior, mid, senior), with refactoring smells as the largest category (about 35%). Content quality outranks feature count: a wrong explanation or an unrealistic snippet costs the learner more than a missing feature.
Non-negotiables
• The original code view never shows hints, annotations or the snippet's type. Review comments appear only after reveal, on a separate annotated copy.
• Every bug is real and reproducible. Every "clean" snippet really is clean. Every refactored version preserves behavior unless the write-up says otherwise.
• Works well on a phone (about 390 px wide) and on desktop.
• Stop at the checkpoints in Section 'Validation and milestones' and show the learner samples before scaling up.
Product requirements
One exercise runs in three stages: read, optionally answer, then reveal. Everything else in the app supports finding the next exercise and remembering what was done.
The exercise flow
1. Read. Show a neutral title ("Shipping cost calculator", never "Flag argument in shipping"), the language, track, length, a one- or two-sentence context line ("Billing module in a Django app, called from two views"), and the code. No kind, topic, smell names or hints. The code is scrollable, with line numbers.
2. Answer (optional). About 60% of snippets carry 1 to 3 questions. A "Questions" button appears only on those. The learner can answer or skip. Answers are checked locally, but the explanations stay hidden until reveal.
3. Reveal. One clear "Reveal review" button. It shows, in order:
    1. The verdict: kind (bug, smell or clean), a revealing headline ("Two flag arguments hide six pricing rules"), and topic tags.
    2. Question results, with the correct answer and explanation for each.
    3. Review comments on an annotated copy of the code: GitHub-style threads under the lines they reference, each with a severity label. The original code view stays untouched.
    4. The write-up: an article-style explanation, the improved or fixed code, a before/after diff toggle, and takeaways.
A setting, off by default, shows the kind before reading. This is for focused practice like "I only want smells today".
Question types
Type
What the learner does
Checked by
mcq
Picks one option of 3 to 5
Exact match
multi
Picks all that apply
Exact set match
line
Taps one or more lines in the code
Any line in the accepted range
short
Types a short answer
Self-graded: learner compares with the model answer and marks right or wrong
Library and navigation
• Home: a "Next exercise" button that picks an unread snippet matching the current filters. Below it, track and language progress, plus "Continue" for a snippet opened but not revealed.
• Browse: a list filterable by language, track, length (short, medium, long) and status (new, read, revealed, bookmarked, missed a question). Topic and kind filters exist but hide behind "Practice mode" so they don't spoil the default flow.
• Search over titles and, after reveal, headlines and tags.
• Previous and next within the current filtered list.
Progress (keep it light)
Per snippet, store: status (new, opened, revealed), question results, bookmark, a free-text note, and the time of the last visit. Show accuracy per topic, but only for revealed snippets. Sync across phone and desktop as Section 'App architecture' describes. No accounts, streaks, points or social features.
Out of scope
No code execution in the browser, no AI grading, no live generation of new snippets, no user-submitted content.
Curriculum
The library has 300 snippets: 4 languages × 3 tracks × 25 each. Refactoring smells make up 104 of them (35%).
Languages
Language
What it covers
Conventions
Python
Services (FastAPI, Flask, Django-style), scripts, data handling, CLIs
3.11+, type hints in about 70% of snippets, PEP 8, stdlib first
TypeScript
Framework-free domain logic, types and generics, utilities, state machines
TS 5.x, strict on, ES modules
React
Function components, hooks, forms, data fetching, context, lists
React 18+, TSX, no class components except one legacy-refactor exercise per track
Node
HTTP handlers (Express or Fastify), streams, fs, queues, CLI tools, config, async control flow
Node 20+, about 60% TS and 40% modern ESM JavaScript
Tracks
• Junior: one file, one concern, familiar domains. Bugs are local (off-by-one, wrong comparison, mutated argument). Smells are visible within a screen (naming, magic numbers, duplication, deep nesting).
• Mid: several functions or a small module. Bugs need you to trace state or async order. Smells involve design: flag arguments, feature envy, primitive obsession, data clumps, effect misuse in React.
• Senior: module boundaries, concurrency, failure modes, API contracts and trade-offs. Bugs include race conditions, partial failures, cache invalidation and leaks. Smells are architectural: shotgun surgery, divergent change, leaky abstractions, speculative generality. Some exercises have no single right answer, and the write-up weighs options.
Topic mix per language
Every language uses this recipe. Each row is the primary topic; a snippet may carry secondary tags.
Primary topic
Junior
Mid
Senior
Per language
All 4 languages
Refactoring smells
8
9
9
26
104
Logic bugs
6
4
3
13
52
Error handling
3
3
2
8
32
API and naming design
3
2
3
8
32
Security basics
1
2
3
6
24
Performance
0
2
3
5
20
Testing
1
2
2
5
20
Fundamentals
3
1
0
4
16
Total
25
25
25
75
300
Kind and length mix per cell (one language × one track = 25)
• Kind: 9 or 10 smell, 8 or 9 bug, 6 or 7 clean. At least 2 of the clean ones are "looks wrong but is correct" traps, so the learner stops assuming every snippet has a problem. A smell-topic slot can be clean when it shows the after-state done well.
• Length: 8 short (10 to 40 lines), 11 medium (41 to 120), 6 long (121 to 300). Senior skews longer: at least 3 long ones per senior cell.
• Domains: rotate, and use no domain more than 3 times per cell. Pool: billing and invoices, shipping, auth and sessions, notifications, search, inventory, scheduling and calendars, file import and export, feature flags, rate limiting, analytics events, user settings, chat, payments webhooks, caching, job queues, reporting, CMS content, geolocation, IoT telemetry.
Smell catalog (the core)
Each smell snippet names one or two primary smells and the refactorings that fix them, using these canonical names. Spread them out: no smell is primary more than 4 times per language.
• General smells: Mysterious Name, Long Function, Long Parameter List, Duplicated Code, Feature Envy, Data Clumps, Primitive Obsession, Repeated Switches, Flag Argument, Deep Nesting, Magic Literals, Global or Mutable Shared Data, Shotgun Surgery, Divergent Change, Message Chains, Middle Man, Speculative Generality, Temporary Field, Large Class or God Module, Refused Bequest, Comments as Deodorant, Dead Code, Loops That Should Be Pipelines, Insider Trading, Lazy Element, Mixed Levels of Abstraction, Query and Modifier Combined.
• Python: dicts used as objects, isinstance ladders, kitchen-sink utils.py, bare except, getters and setters ported from Java, mutable class attributes.
• TypeScript: any leaking across boundaries, optional-everything types, stringly-typed state, unsafe as assertions, enum vs union misuse, boolean soup instead of discriminated unions.
• React: derived state in useEffect, effect chains, prop drilling, god components, boolean prop explosion, duplicated server state, unstable inline deps, useState used for refs, list keys from index.
• Node: fat route handlers, callback and promise mixing, config read everywhere, swallowed errors in streams, process.env scattered through the code, sync fs calls in request paths.
• Refactorings to name: Extract Function, Inline Function, Extract Variable, Rename, Introduce Parameter Object, Replace Primitive with Object, Replace Conditional with Polymorphism, Replace Conditional with Lookup Table, Decompose Conditional, Replace Nested Conditional with Guard Clauses, Remove Flag Argument, Split Phase, Move Function, Combine Functions into Class, Encapsulate Variable, Replace Loop with Pipeline, Separate Query from Modifier, Replace Magic Literal, Introduce Discriminated Union, Lift State Up, Extract Custom Hook, Derive Instead of Sync.
Bug and topic catalog
• Logic bugs: off-by-one, wrong boundary (< vs <=), inverted condition, falsy-zero (if (!count)), mutable default arguments, aliasing and shared mutation, stale closures, timezone and date math, float money, integer division, sort comparators, short-circuit mistakes, async ordering, missing await, race conditions (senior).
• Error handling: swallowed exceptions, catching too broadly, lost stack traces, errors as null, partial writes with no rollback, retries without backoff or idempotency, unhandled promise rejections, error boundaries in React.
• API and naming design: misleading names, inconsistent return types, boolean parameters, leaky abstractions, REST resource design, function signatures that invite misuse, hook APIs.
• Security basics: SQL injection, path traversal, XSS via dangerouslySetInnerHTML, secrets in code or logs, missing authorization checks (IDOR), unsafe deserialization, weak token comparison, open redirects, prototype pollution. Defensive, educational framing only.
• Performance: N+1 queries, quadratic loops, unnecessary re-renders, missing memoization (and premature memoization), blocking the event loop, unbounded caches, loading whole files into memory.
• Testing: tests that assert nothing, over-mocking, testing implementation details, flaky time-dependent tests, missing edge cases, untestable design (hidden dependencies) and the refactor that makes it testable.
• Fundamentals: scope, references vs values, truthiness, iteration protocols, equality, immutability, basic complexity.
Content schema
Helpers write one Markdown file per snippet. A build script validates them and compiles them to JSON. Markdown avoids escaping code inside JSON strings, which is where generated content usually breaks.
File location and IDs
• Path: content/<lang>/<level>/<id>.md, for example content/python/mid/py-mid-017.md.
• ID: <lang-prefix>-<level>-<NNN>. Prefixes are py, ts, react, node. Numbers come from the slot plan, never chosen by a helper.
• Verification files live beside it: verify/<lang>/<id>/ (see Section 'Quality bar').
Authoring format
---
id: py-mid-017
title: Shipping cost calculator          # neutral, shown before reveal
headline: Two flag arguments hide six pricing rules   # revealing, shown after
lang: python                            # python | typescript | react | node
level: mid                              # junior | mid | senior
kind: smell                             # bug | smell | clean
topic: refactoring                      # refactoring | logic | errors | api-naming | security | performance | testing | fundamentals
tags: [flag-argument, repeated-switches, magic-literals]
smells: [Flag Argument, Repeated Switches, Magic Literals]       # canonical names; smell kind only
refactorings: [Remove Flag Argument, Replace Conditional with Lookup Table, Split Phase]
bug_class: null                         # e.g. off-by-one; bug kind only
domain: shipping
context: Pricing helper in a Django storefront, called from checkout and the cart preview.
est_minutes: 6
---

## Code

```python
...the snippet, exactly as the learner sees it...
```

## Questions

### Q1 mcq
A member in the US picks standard shipping on a $40 order. What do they pay?
- [ ] The standard US rate minus 10%
- [x] Nothing
- [ ] The full standard US rate
> Line 23 zeroes the cost for US members on standard shipping before any discount applies.

### Q2 line
Which line restates a rule that already appears elsewhere?
answer: 28
> Line 28 repeats the "US and not express" test from line 23.

## Review

- L1 | smell | Two booleans: callers write `calculate_shipping(order, True, False)`. ...
- L6-20 | smell | Six rates encoded as nested branches. ...
- L31 | question | Floats for money. ...

## Write-up

### Verdict
### What to notice
### Why it matters
### Improved version
```python
...
```
### Takeaways
### Go deeper
Field rules
• ## Code, ## Review and ## Write-up are required. ## Questions is optional; aim for 60% of snippets.
• A question header is ### Q<n> <type>, with type mcq, multi, line or short. mcq and multi use - [ ] and - [x]. line uses answer: 28 or answer: 28-31. short uses answer: <model answer>. Each question ends with a > explanation.
• A review comment line is L<start>[-<end>] | <severity> | <comment>. Severity is one of bug, security, perf, smell, design, nit, question, praise. Comments may run several sentences and include inline code.
• ## Write-up subsections are fixed, in that order. For bug, "Improved version" becomes "Fixed version". For clean, it becomes "What makes this good" and may hold no code.
Compiled JSON
The build emits public/data/index.json (metadata only, for lists and filters) and public/data/s/<id>.json (one per snippet, loaded on open).
type Lang = 'python' | 'typescript' | 'react' | 'node';
type Level = 'junior' | 'mid' | 'senior';
type Kind = 'bug' | 'smell' | 'clean';
type Severity = 'bug' | 'security' | 'perf' | 'smell' | 'design' | 'nit' | 'question' | 'praise';

interface SnippetMeta {
  id: string; title: string; lang: Lang; level: Level;
  lines: number; lengthBucket: 'short' | 'medium' | 'long';
  estMinutes: number; hasQuestions: boolean; domain: string;
  // spoilers: the UI reads these only after reveal or in practice mode
  kind: Kind; topic: string; tags: string[]; headline: string;
}

interface Snippet extends SnippetMeta {
  context: string;
  code: { source: string; language: string; html: string[] }; // html = one pre-highlighted string per line
  questions: Question[];
  review: { start: number; end: number; severity: Severity; html: string }[];
  writeup: { section: string; html: string }[];
  improved?: { source: string; html: string[] };             // for the diff toggle
  smells: string[]; refactorings: string[]; bugClass: string | null;
}

type Question =
  | { id: string; type: 'mcq' | 'multi'; prompt: string; options: string[]; correct: number[]; explanation: string }
  | { id: string; type: 'line'; prompt: string; accept: [number, number]; explanation: string }
  | { id: string; type: 'short'; prompt: string; modelAnswer: string; explanation: string };
Quality bar
A snippet passes when a strong senior engineer would believe it came from a real codebase and agree with every claim in its write-up. Every helper gets this section verbatim.
The code
• Realistic. Write code that someone would plausibly commit: real domain names, real libraries, sensible structure. No foo, bar, doStuff, data2, unless a bad name is the point.
• No tells. No comments that point at the problem (# TODO fix, // careful here), no names like buggyTotal, and no oddly placed blank lines around the defect. Clean and buggy snippets should look equally polished at a glance.
• One primary issue. A bug snippet has exactly one primary bug. It may have minor nits, but no second unrelated bug. A smell snippet works correctly and has one or two primary smells. A clean snippet has nothing a reviewer would block on.
• Bugs are semantic, never syntactic. The code must parse, type-check and run. No typos, missing imports or syntax errors as the "bug".
• Self-contained. Show the imports. External services (DB, HTTP, queues) appear behind a named client or stub that a reader can understand without seeing it.
• Current idioms. Python 3.11+, TS 5 strict, React 18+ hooks, Node 20+. No var, no componentWillMount, no Python 2 idioms, unless the exercise is about legacy code and says so in its context.
• Length matches the slot. Long snippets earn their length with real structure, never padding.
Questions
• Test reading, not trivia: "what does this return for X", "which line", "what breaks if Y changes".
• Distractors are plausible mistakes a real reader would make. No joke options.
• Every bug snippet with questions includes one line question that locates the bug.
• Clean trap snippets ask "Is there a bug here?", and "No" is correct.
Review comments
• 3 to 8 per snippet. Each names a specific line range and says what is wrong, why it matters, and what to do instead, in 1 to 4 sentences.
• Never vague. Not "could be cleaner". Instead: "Extract the rate lookup so adding a zone touches one table, not three branches."
• Include praise where it's deserved, at least once on every clean snippet. Learning what good looks like is half the point.
• Write in a respectful peer-review voice.
Write-up
• Length by track: junior 250 to 450 words, mid 400 to 700, senior 600 to 1,000, excluding code.
• Verdict: two sentences on what this code is and the main finding.
• What to notice: the reading path. Which lines a skilled reviewer looks at first, and the clue that gives it away. This teaches the skill, not just the answer.
• Why it matters: the concrete cost (the incident, the change that becomes painful, the user who sees wrong data).
• Improved or fixed version: complete, runnable code. Proportionate: don't turn 15 lines into three classes. For a refactor, say whether behavior is preserved and point out any deliberate behavior change.
• Takeaways: 2 to 4 bullets the learner can reuse on other code.
• Go deeper: 1 to 3 named references (for example Fowler's Refactoring, 2nd ed., the specific chapter; OWASP Top 10 category; React docs page title). No invented URLs.
• Senior write-ups discuss trade-offs and at least one alternative fix.
Verification (required, run by the build)
Each snippet ships a harness in verify/<lang>/<id>/:
• bug: a test that fails against the snippet and passes against the fixed version.
• smell: a characterization test that passes against both the original and the improved version, proving behavior is preserved (or documenting the intended change).
• clean: a test that passes, including the edge case a trap snippet seems to get wrong.
• Tools: Python uses pytest, plus ruff and mypy on typed snippets. TypeScript and Node use vitest and tsc --noEmit --strict. React uses vitest with @testing-library/react where the behavior is observable, otherwise tsc only, with a note.
• Security snippets demonstrate the flaw with a minimal, harmless input (for example ' OR '1'='1 against an in-memory SQLite). Never ship working exploit tooling.
Reject on sight
• The write-up walks the code line by line instead of explaining the issue.
• The improved version silently changes behavior, or is more complex than the problem.
• A "clean" snippet has a smell a reviewer would flag.
• The snippet duplicates another slot's scenario and issue.
• Facts that can't be checked: invented statistics, CVE numbers or URLs.
Worked example (the gold standard every helper sees)
---
id: py-mid-017
title: Shipping cost calculator
headline: Two flag arguments hide six pricing rules
lang: python
level: mid
kind: smell
topic: refactoring
tags: [flag-argument, repeated-switches, magic-literals, primitive-obsession]
smells: [Flag Argument, Repeated Switches, Magic Literals]
refactorings: [Remove Flag Argument, Replace Conditional with Lookup Table, Split Phase]
bug_class: null
domain: shipping
context: Pricing helper in a Django storefront, called from checkout and the cart preview.
est_minutes: 6
---

## Code

```python
def calculate_shipping(order, express=False, is_member=False):
    total_weight = 0
    for item in order["items"]:
        total_weight += item["weight_kg"] * item["qty"]

    if order["country"] == "US":
        if express:
            cost = 12.0 + total_weight * 1.5
        else:
            cost = 5.0 + total_weight * 0.75
    elif order["country"] in ("CA", "MX"):
        if express:
            cost = 20.0 + total_weight * 2.25
        else:
            cost = 9.0 + total_weight * 1.1
    else:
        if express:
            cost = 35.0 + total_weight * 4.0
        else:
            cost = 15.0 + total_weight * 2.0

    if is_member:
        if order["country"] == "US" and not express:
            cost = 0
        else:
            cost = cost * 0.9

    if order["subtotal"] > 100 and order["country"] == "US" and not express:
        cost = 0

    return round(cost, 2)
```

## Questions

### Q1 mcq
A member in the US picks standard shipping on a $40 order. What do they pay?
- [ ] The standard US rate minus 10%
- [x] Nothing
- [ ] The full standard US rate
- [ ] $5.00 flat
> Line 23 zeroes the cost for US members on standard shipping. The 10% discount on line 26 only applies to the other cases.

### Q2 line
Which line restates a business rule that already appears elsewhere in the function?
answer: 28
> Line 28 repeats the "US and not express" test from line 23. Free shipping is one policy written in two places.

### Q3 short
Product wants to add an "EU" zone with its own rates. Name the two changes to this function that would make that a one-line edit.
answer: Move the rates into a lookup table keyed by zone and speed, and map countries to zones in one place.
> Today a new zone means a new branch with its own nested `if express`. With a table, it means one new entry.

## Review

- L1 | smell | Two booleans in the signature. Call sites read `calculate_shipping(order, True, False)`, and nobody can tell which flag is which without opening this file. Replace `express` with a `Speed` enum and pass the customer (or a `is_member` keyword-only argument).
- L2-4 | design | Weight is a fact about the order, computed here by reaching into its dict. Give the order a `total_weight_kg` property so every caller gets the same answer.
- L6-20 | smell | Six rates encoded as nested branches with bare numbers. This is data dressed up as control flow. A table keyed by `(zone, speed)` makes the rates reviewable at a glance and adding a zone a one-line change.
- L23 | smell | "US and standard shipping" is a policy concept, and it appears again on line 28. Name it once (`domestic_standard`) so the two free-shipping rules can't drift apart.
- L22-29 | design | Pricing (rate times weight) and promotions (member discount, free shipping) are tangled. Split them into two phases: compute the base cost, then apply rules. The free-shipping checks can then run first and return early.
- L31 | question | Floats for money: `round()` rounds half to even, and floats can't represent most cents exactly (`round(2.675, 2)` is `2.67`). Is that acceptable for checkout totals? `Decimal` with `ROUND_HALF_UP` is the usual choice. That's a behavior change, so ship it separately from the refactor.
- L1-31 | praise | The function is pure: no I/O, no globals, deterministic. That makes the refactor safe to do with a characterization test, so keep that property.

## Write-up

### Verdict
This function prices shipping correctly, but it hides six rates and two promotions inside nested conditionals driven by boolean flags. The fix is to turn the rates into data and separate pricing from promotions.

### What to notice
Start with the signature: two boolean defaults are the strongest early clue that one function is doing several jobs. Then scan the shape. Lines 6 to 20 repeat the same `if express` split three times with only the numbers changing, which signals a table, not logic. Finally, search for repeated conditions: `country == "US" and not express` appears on lines 23 and 28. Repeated predicates are where rules drift apart.

### Why it matters
Pricing code changes often, usually under deadline. Adding an EU zone today means a new branch with its own nested flag check, and adding a third speed means editing every branch (Shotgun Surgery inside one function). The duplicated free-shipping condition is a latent bug: if marketing changes the threshold rule, someone will update line 28 and miss line 23.

### Improved version
Behavior is preserved except for the move to `Decimal`, which you would land as a separate commit.

```python
from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP
from enum import Enum


class Speed(Enum):
    STANDARD = "standard"
    EXPRESS = "express"


class Zone(Enum):
    DOMESTIC = "domestic"
    NEIGHBOR = "neighbor"
    INTERNATIONAL = "international"


@dataclass(frozen=True)
class Rate:
    base: Decimal
    per_kg: Decimal


@dataclass(frozen=True)
class Order:
    country: str
    subtotal: Decimal
    total_weight_kg: Decimal


RATES = {
    (Zone.DOMESTIC, Speed.STANDARD): Rate(Decimal("5.00"), Decimal("0.75")),
    (Zone.DOMESTIC, Speed.EXPRESS): Rate(Decimal("12.00"), Decimal("1.50")),
    (Zone.NEIGHBOR, Speed.STANDARD): Rate(Decimal("9.00"), Decimal("1.10")),
    (Zone.NEIGHBOR, Speed.EXPRESS): Rate(Decimal("20.00"), Decimal("2.25")),
    (Zone.INTERNATIONAL, Speed.STANDARD): Rate(Decimal("15.00"), Decimal("2.00")),
    (Zone.INTERNATIONAL, Speed.EXPRESS): Rate(Decimal("35.00"), Decimal("4.00")),
}
NEIGHBORS = {"CA", "MX"}
FREE_SHIPPING_THRESHOLD = Decimal("100")
MEMBER_DISCOUNT = Decimal("0.9")


def zone_for(country: str) -> Zone:
    if country == "US":
        return Zone.DOMESTIC
    if country in NEIGHBORS:
        return Zone.NEIGHBOR
    return Zone.INTERNATIONAL


def ships_free(subtotal: Decimal, zone: Zone, speed: Speed, is_member: bool) -> bool:
    domestic_standard = zone is Zone.DOMESTIC and speed is Speed.STANDARD
    return domestic_standard and (is_member or subtotal > FREE_SHIPPING_THRESHOLD)


def shipping_cost(order: Order, speed: Speed, *, is_member: bool) -> Decimal:
    zone = zone_for(order.country)
    if ships_free(order.subtotal, zone, speed, is_member):
        return Decimal("0.00")
    rate = RATES[(zone, speed)]
    cost = rate.base + rate.per_kg * order.total_weight_kg
    if is_member:
        cost *= MEMBER_DISCOUNT
    return cost.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
```

### Takeaways
- Boolean parameters are a smell at the call site first: if the call reads `f(x, True, False)`, reach for an enum or keyword-only arguments.
- When branches differ only in their numbers, the numbers want to be a table.
- A condition written twice is a rule waiting to drift. Name it once.
- Split "compute the price" from "apply the promotions": each phase becomes small enough to test on its own.

### Go deeper
- Martin Fowler, *Refactoring* (2nd ed.), "Remove Flag Argument" and "Split Phase".
- Python docs, `decimal` module, "Quick-start tutorial".
Its verify/python/py-mid-017/ holds a characterization test that runs the original and the improved function over a grid of countries, speeds, member flags, weights and subtotals, and asserts equal results to the cent.
Parallel generation plan
You are the orchestrator. Helpers write snippets in parallel, separate helpers review them, and you own the plan, the tooling, the merge and the final audit. A helper never picks its own topic or ID: the slot plan does.
Roles
Role
Count
Owns
Never does
Orchestrator (you)
1
Slot plan, schema, build and validator, gold examples, app, merge, audit
Writes bulk content
Writer helper
12 in the pilot, 24 in the main wave
Its assigned slots: snippet file and verify harness
Edits other slots, changes the plan or schema
Reviewer helper
12, one per cell
Scoring a cell's snippets against the quality bar
Reviews snippets it wrote, rewrites content itself
Fixer helper
As needed
Applying a reviewer's issue list to named slots
Touches slots without issues
Run at most 8 to 12 helpers at once if your environment limits concurrency. Give each helper a fresh context containing only what its brief lists.
Step 1: build the slot plan
Write plan/slots.yaml with all 300 slots before any helper starts. It must match the matrix in Section 'Curriculum' exactly. Spread smells, bug classes and domains so no cell repeats a scenario. Each slot:
- id: py-mid-017
  lang: python
  level: mid
  topic: refactoring
  kind: smell
  primary: [Flag Argument, Repeated Switches]
  domain: shipping
  length: short            # short | medium | long
  questions: true
  brief: Pricing function with express and member flags and per-zone branches
Then run a script that checks counts per cell, topic, kind and length against the matrix. Show the plan at Checkpoint 0.
Step 2: waves
1. Pilot: 12 writers, one per cell, 3 slots each (36 snippets). Review them yourself plus one reviewer pass. Fix the brief and rubric based on what went wrong, then stop at Checkpoint 1.
2. Main wave: 24 writers, two per cell, about 11 slots each (the remaining 264). Split each cell so both writers get a mix of topics and kinds.
3. Review wave: 12 reviewers, one per cell, each in a fresh context. Each returns review/<cell>.json: per slot, a score from 1 to 5 on realism, correctness, teaching value and write-up quality, plus a list of concrete issues.
4. Fix wave: any slot scoring below 4 on any axis, or failing verification, goes to a fixer with the issues attached. Re-review fixed slots. A slot failing twice gets rewritten from scratch by a new writer.
5. Audit: you read a random 10% (30 snippets, at least 2 per cell) end to end, and every slot the reviewers flagged as borderline.
Writer brief (template)
Fill the braces and give each writer this text, plus Sections 'Content schema' and 'Quality bar' verbatim, plus the gold example for its language.
You are writing exercises for Code Reading Gym, a code-reading trainer for one engineer.

Your slots: {slot list from plan/slots.yaml, full YAML}
Language and track: {lang} / {level}
Output: one file per slot at content/{lang}/{level}/{id}.md, and a harness at verify/{lang}/{id}/.

Rules:
1. Follow the authoring format and the quality bar exactly. Field names, section names and severity values are fixed.
2. Write the slot you were given: its kind, topic, primary issue, domain and length bucket. If a slot's brief is unworkable, write the closest realistic version and explain why in a NOTES.md next to the file. Never skip a slot.
3. Before writing the review and questions, number the code lines and refer to them exactly. Line references are checked automatically.
4. Run the harness: for a bug, the test fails on the snippet and passes on the fix. For a smell, it passes on both. For clean, it passes. Also run the type checker or linter for the language. Do not report a slot done until both pass.
5. Check your own work against "Reject on sight" before finishing.
6. Reply with a table: id, lines, kind, harness result, anything you were unsure about.
Reviewer brief (template)
You review exercises for Code Reading Gym. You did not write them. Be demanding: the learner trusts every word.

Cell: {lang} / {level}. Files: content/{lang}/{level}/*.md and verify/{lang}/*.
For each snippet:
1. Read the code first, cold, as the learner would, and write down what you find before reading the write-up.
2. Compare with the write-up. Flag anything it misses, overstates or gets wrong.
3. Check the kind is honest: does the bug exist, does the smell snippet work, is the clean one clean?
4. Check line references, question answers, and that the improved version is proportionate and preserves behavior.
5. Check the snippet isn't a near-duplicate of another one in this cell.
Output review/{lang}-{level}.json: [{id, scores:{realism, correctness, teaching, writeup}, issues:["L12: ..."], verdict: pass|fix|rewrite}].
Merge and dedupe
• Writers commit only their own paths. You merge, then run the full build and validator.
• Dedupe: flag any two snippets in the same language whose normalized code shares over 40% of its 5-token shingles, or that share domain, primary issue and track. Rewrite one of each pair.
• Keep plan/status.yaml updated (slot, writer, review verdict, harness result) so a run can resume after interruption.
App architecture
A static single-page app with all content compiled at build time. There's no server: highlighting and Markdown rendering happen in the build, so the phone does no heavy work.
Stack
Concern
Choice
Why
App
Vite, React 18, TypeScript strict
Small, fast, familiar
Styling
Plain CSS with custom properties (tokens)
No framework needed for a handful of screens
Routing
Hash routes (#/s/py-mid-017, #/browse)
Works on any static host and inside a sandboxed frame
Syntax highlighting
Shiki at build time, emitted as one HTML string per line, light and dark themes
Exact line mapping for review threads and line questions, zero runtime cost
Markdown
unified + remark-gfm + rehype at build time; code blocks inside write-ups also go through Shiki
Consistent rendering
Diff
Line diff computed at build (the diff package) between code and improved
The before/after toggle needs no runtime library
Build scripts
Node 20 + tsx: parse, validate, verify, compile
One npm run content runs them all
App tests
Vitest + Testing Library for the flow; Playwright for one phone and one desktop smoke run
Covers the reveal flow and layout
Repository layout
content/<lang>/<level>/<id>.md     authored snippets
verify/<lang>/<id>/                per-snippet harness (pytest or vitest)
plan/slots.yaml                    the 300-slot plan
plan/status.yaml                   progress of generation
review/<lang>-<level>.json         reviewer output
scripts/                           parse, validate, verify, compile, dedupe, coverage
public/data/index.json             compiled metadata
public/data/s/<id>.json            compiled snippets
src/                               the app
Validator (fails the build)
• Front matter: required fields present, enums valid, ID matches path and slot plan.
• Every review range and line answer falls within the code's line count.
• MCQ has exactly one correct option and multi has at least one. Every question has an explanation.
• Write-up has the fixed subsections in order and the word count fits the track.
• Kind rules: smell has smells and refactorings, bug has bug_class and a fixed version, clean has at least one praise comment.
• Coverage matches the matrix, and the dedupe check passes.
• npm run verify runs every harness; any failure fails the build.
Data loading
Load index.json (about 100 KB for 300 entries) at startup. Fetch s/<id>.json when a snippet opens, and prefetch the next one in the current filter. Use relative URLs only, and set the Vite base to ./.
Progress storage and sync
Put all persistence behind one interface, so the storage backend can change without touching the UI:
interface ProgressStore {
  load(): Promise<Record<string, SnippetProgress>>;
  save(id: string, p: SnippetProgress): Promise<void>;
}
interface SnippetProgress {
  status: 'opened' | 'revealed';
  answers?: Record<string, { correct: boolean; value: unknown }>;
  bookmarked?: boolean; note?: string; updatedAt: string;
}
• Default: LocalStore on localStorage, wrapped in try/catch, so the app works when storage is missing.
• Cross-device (the learner uses both phone and desktop): implement one synced store. If the app is published as a claude.ai artifact, use the artifact db capability with per-user documents under data/users/<id>/progress. Otherwise use a small hosted store (for example a Supabase table keyed by an anonymous user ID). Merge on load with last-write-wins per snippet using updatedAt.
• Fallback: Settings offers "Copy progress" and "Paste progress" as JSON text, so progress can always move between devices by hand.
Hosting
The dist/ folder must run from any static host (GitHub Pages, Netlify, Vercel) or as a multi-file claude.ai artifact. That means no external requests except Google Fonts, no service worker requirement, and no window.open or alert.
UI/UX spec
The code is the hero on every screen. Design for long, focused reading sessions: calm surfaces, a strong monospace face, high contrast, and nothing moving while the learner reads.
Screens
Screen
Purpose
Key elements
Home
Start the next exercise in one tap
Next exercise button, Continue card, progress per track and language, current filters as chips
Browse
Find a specific snippet
Filter bar, search, list rows (title, language, track, lines, status icon), Practice mode toggle
Exercise
Read, answer, reveal
Header, context line, code viewer, Questions and Reveal buttons, review panel after reveal
Settings
Preferences and data
Theme, code font size, wrap default, show kind before reading, copy or paste progress
Exercise layout by width

Phone (under 768 px)
Desktop (768 px and up)
Before reveal
Code fills the screen. A sticky bottom bar holds Questions (when present) and Reveal review
Code centered at a comfortable width (up to about 100 characters), same buttons in a header toolbar
Questions
Bottom sheet over the code, so line questions can still tap lines
Side panel on the right, code stays visible on the left
After reveal
Tabs: Code, Review, Write-up. Review opens first
Two panes: original code left, reveal panel right with Review and Write-up tabs. Drag to resize; width remembered
Navigation
Swipe is off (it conflicts with horizontal code scroll); previous and next live in the header
Previous and next buttons, plus j and k keys
Code viewer
• Line numbers in a sticky gutter that doesn't scroll horizontally with the code.
• Wrap toggle. Off by default on desktop (horizontal scroll inside the code block only, never the page). On by default on phone, with wrapped lines indented under their start and the line number shown once.
• Font size control (A- and A+, 12 to 18 px), remembered per device. Tab width 4 for Python and 2 for the others.
• Tap or click a line number to highlight it. During a line question, tapping selects the answer.
• Long snippets: a "Jump to line" box and a slim scroll indicator. No code folding: hiding code defeats the exercise.
• Copy code button.
Reveal panel
• Verdict card at the top: kind as a colored pill (bug, smell, clean), the headline, tags, then the question score if any.
• Review tab: an annotated copy of the code. Each comment appears as a thread card directly under its last referenced line, with the range tinted, a severity pill, and the comment text. A "Comments only" toggle collapses the code to just the commented ranges with 2 lines of context.
• Write-up tab: article typography (line length about 70 characters, generous leading). The improved version shows with a toggle: Improved, Diff, Original.
• Severity colors are semantic and consistent: bug and security red, perf orange, smell amber, design blue, nit and question grey, praise green. Every pill also has a text label, so color is never the only signal.
Accessibility and polish
• Light and dark themes following the system setting, with a manual override. Both pass WCAG AA contrast for code tokens and UI text.
• Full keyboard use on desktop: r reveals, q opens questions, j and k move between snippets, / focuses search. Focus rings are always visible.
• Touch targets at least 44 px. The reveal button sits within thumb reach on phones and respects safe-area insets.
• Respect prefers-reduced-motion. Use no animation on the code view itself.
• Code text is selectable. Screen readers get the code as a single labeled region, with review comments announced in line order.
Visual direction
A focused editor feel: neutral surfaces with a slight cool tint, one accent color for primary actions, a distinctive monospace face for code (for example JetBrains Mono or IBM Plex Mono from Google Fonts), and a readable sans for the write-ups. Avoid gradients, emoji, and decorative illustration.
Validation and milestones
The work runs in five phases with three checkpoints where you stop and wait for the learner. Never start the main content wave before Checkpoint 1 is approved: fixing a brief costs minutes, and fixing 264 snippets costs hours.
The learner sees real output twice before the bulk of the content exists: four gold snippets, then six pilot snippets.
At each checkpoint, show
• Checkpoint 0: the slot plan's coverage report, the 4 gold snippets (one per language) running in the app on phone and desktop widths, and any spec questions.
• Checkpoint 1: 6 pilot snippets you pick (one per language plus two senior), the reviewer scores for the pilot, and what you changed in the briefs as a result.
• Checkpoint 2: the coverage report, the verify summary (all harnesses green), the audit notes, and the deployed link.
Acceptance criteria
[ ] 300 snippets compiled, matching the matrix per language, track, topic, kind and length bucket
[ ] At least 100 smell snippets, each naming canonical smells and refactorings
[ ] Every harness passes: bug tests fail on the original and pass on the fix, smell tests pass on both versions
[ ] Validator passes: line references, question answers, write-up sections and word counts
[ ] No pair of snippets fails the dedupe check
[ ] Every snippet scores 4 or higher on all four reviewer axes
[ ] Before reveal, nothing on screen hints at the kind, topic or issue
[ ] Review comments appear only on the annotated copy, never on the original code
[ ] Phone (390 px): code readable with wrap on, reveal reachable by thumb, no page-level horizontal scroll
[ ] Desktop: two-pane reveal, keyboard shortcuts work
[ ] Light and dark themes pass AA contrast
[ ] Progress persists across reloads, and moves between phone and desktop (synced store or copy and paste)
[ ] Playwright smoke runs pass at 390 px and 1280 px