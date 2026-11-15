---
id: node-junior-027
title: Batch job submission route
headline: An async callback inside forEach lets the reply go out before any job is stored
lang: node
level: junior
kind: bug
topic: logic
tags: [async-callback, foreach-async, unhandled-rejection, fire-and-forget]
smells: []
refactorings: []
bug_class: async-ordering
domain: job-queues
context: Express 5 route in the API of a background job service. Internal tools post a batch of jobs, and workers pick them up from the store that `jobStore.enqueue` writes to. JSON body parsing is mounted on the app.
est_minutes: 6
path: async
notice_first: L54-59
questions_in_order: true
---

## Code

```javascript
import { Router } from 'express';
import { jobStore } from './jobStore.js';
import { logger } from './logger.js';

const MAX_BATCH_SIZE = 200;
const JOB_TYPES = new Set(['send-email', 'resize-image', 'export-report']);
const PRIORITIES = ['low', 'normal', 'high'];

class InvalidJobError extends Error {}

function parseJob(raw, index) {
  if (typeof raw !== 'object' || raw === null) {
    throw new InvalidJobError(`jobs[${index}] must be an object`);
  }
  if (!JOB_TYPES.has(raw.type)) {
    throw new InvalidJobError(`jobs[${index}].type must be one of ${[...JOB_TYPES].join(', ')}`);
  }
  const priority = raw.priority ?? 'normal';
  if (!PRIORITIES.includes(priority)) {
    throw new InvalidJobError(`jobs[${index}].priority must be one of ${PRIORITIES.join(', ')}`);
  }
  let runAt = null;
  if (raw.runAt !== undefined) {
    runAt = new Date(raw.runAt);
    if (Number.isNaN(runAt.getTime())) {
      throw new InvalidJobError(`jobs[${index}].runAt is not a valid date`);
    }
  }
  return { type: raw.type, payload: raw.payload ?? {}, priority, runAt };
}

export async function enqueueBatch(req, res) {
  const items = req.body?.jobs;
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'jobs must be a non-empty array' });
    return;
  }
  if (items.length > MAX_BATCH_SIZE) {
    res.status(413).json({ error: `a batch holds at most ${MAX_BATCH_SIZE} jobs` });
    return;
  }

  let jobs;
  try {
    jobs = items.map(parseJob);
  } catch (err) {
    if (err instanceof InvalidJobError) {
      res.status(400).json({ error: err.message });
      return;
    }
    throw err;
  }

  jobs.forEach(async (job) => {
    await jobStore.enqueue(job);
  });

  logger.info({ count: jobs.length }, 'job batch enqueued');
  res.json({ status: 'done', enqueued: jobs.length });
}

export const jobsRouter = Router();
jobsRouter.post('/jobs/batch', enqueueBatch);
```

## Questions

### Q1 mcq
A client posts a batch of three valid jobs. The store saves the first and third, and its call for the second rejects with a connection error. What does the client receive?
- [x] `200` with `{ status: 'done', enqueued: 3 }`
  why: The reply is sent before any save settles, so the failure cannot change it.
- [ ] `200` with `{ status: 'done', enqueued: 2 }`
  why: Assumes the reply waits for the saves and counts the ones that worked.
- [ ] `500` from Express's error handler
  why: Express 5 does forward a rejected handler promise, but this handler's promise has already resolved.
- [ ] `400` with the connection error's message
  why: The `catch` that answers 400 wraps only the parsing, and it is long finished.
> All three saves start, none has finished, and the handler replies on the same tick. The rejection arrives later, inside a callback whose promise nobody holds, so it cannot reach the reply or Express's error handler.

### Q2 line
Which line decides whether the reply waits for the saves to finish?
answer: 54
> Line 54 is where the saves' promises are dropped: `forEach` ignores what its callback returns. The `await` on line 55 pauses only the callback, never `enqueueBatch`.

### Q3 short
What happens to the Node process when the second save in Q1 rejects? The app installs no process-level error handlers.
answer: Nothing awaits that callback's promise, so its rejection is unhandled. Since Node 15 an unhandled rejection is fatal by default, so the process exits and every other request it was serving fails.
point: The rejection is unhandled, because no one awaits the callback's promise.
point: By default (Node 15 and later) that crashes the process.
point: Every other request in flight on that process fails with it.
> Node's default `--unhandled-rejections` mode is `throw`: with no `unhandledRejection` listener, the rejection is raised as an uncaught exception and the process exits with code 1.

## Review

- L54-56 | bug | `forEach` calls each async callback and ignores the promise it returns, so it returns as soon as every save has started. Line 59 reports `done` before anything is stored, and a save that rejects has nobody awaiting it, so its rejection goes unhandled. Map the jobs to promises and `await Promise.all(...)` inside a `try` that answers 503.
- L44-52 | praise | Every item is checked before any is stored, so one bad item refuses the whole batch with nothing half-written. Only `InvalidJobError` becomes a 400; anything else is rethrown and reaches the error handler as a 500, instead of being blamed on the client.
- L24 | question | `new Date(raw.runAt)` accepts anything `Date` can parse: `'2026-03-01'` is midnight UTC, but `'2026-03-01T09:00'` is the server's local time. Should the API require an ISO 8601 timestamp with an offset, so a job never runs hours early depending on where the server is?
- L59 | nit | `status: 'done'` reads as if the jobs had run, but they are only queued. `202 Accepted` with `status: 'queued'` would say what happened. Not part of the fix; it changes what clients read.

## Write-up

### What to notice
A handler should reply only after the work it reports. So start at the reply on line 59 and ask what has finished by then. Lines 11 to 52 are ordinary validation, quick to check: every bad input gets a 400 or 413 before anything is stored.

The only work is on lines 54 to 56, and it looks like waiting: there is an `await`. But `await` pauses the function it is written in, which is the arrow function, not `enqueueBatch`. Each callback runs until `jobStore.enqueue` returns a pending promise, then returns a promise of its own. `forEach` ignores what its callback returns, so it starts all the saves and returns. Lines 58 and 59 run on the same tick, with nothing stored.

Two clues show it without tracing. An `async` callback passed to something that ignores return values (`forEach`, `setTimeout`, an event listener) is fire-and-forget. And `enqueueBatch` is declared `async` but never awaits anything itself.

### Why it matters
The client is told `done` when nothing is stored yet. If a save fails, the job is lost, and the client has no reason to send it again.

The failure is also unhandled. Since Node 15 an unhandled rejection crashes the process by default, so one brief store outage takes down the API process and every request it was serving. Tests with a fast in-memory store pass, because the saves finish before anyone looks.

### Fixed version
The `forEach` becomes `await Promise.all(...)`, and a failed save becomes a logged 503.

```javascript
import { Router } from 'express';
import { jobStore } from './jobStore.js';
import { logger } from './logger.js';

const MAX_BATCH_SIZE = 200;
const JOB_TYPES = new Set(['send-email', 'resize-image', 'export-report']);
const PRIORITIES = ['low', 'normal', 'high'];

class InvalidJobError extends Error {}

function parseJob(raw, index) {
  if (typeof raw !== 'object' || raw === null) {
    throw new InvalidJobError(`jobs[${index}] must be an object`);
  }
  if (!JOB_TYPES.has(raw.type)) {
    throw new InvalidJobError(`jobs[${index}].type must be one of ${[...JOB_TYPES].join(', ')}`);
  }
  const priority = raw.priority ?? 'normal';
  if (!PRIORITIES.includes(priority)) {
    throw new InvalidJobError(`jobs[${index}].priority must be one of ${PRIORITIES.join(', ')}`);
  }
  let runAt = null;
  if (raw.runAt !== undefined) {
    runAt = new Date(raw.runAt);
    if (Number.isNaN(runAt.getTime())) {
      throw new InvalidJobError(`jobs[${index}].runAt is not a valid date`);
    }
  }
  return { type: raw.type, payload: raw.payload ?? {}, priority, runAt };
}

export async function enqueueBatch(req, res) {
  const items = req.body?.jobs;
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'jobs must be a non-empty array' });
    return;
  }
  if (items.length > MAX_BATCH_SIZE) {
    res.status(413).json({ error: `a batch holds at most ${MAX_BATCH_SIZE} jobs` });
    return;
  }

  let jobs;
  try {
    jobs = items.map(parseJob);
  } catch (err) {
    if (err instanceof InvalidJobError) {
      res.status(400).json({ error: err.message });
      return;
    }
    throw err;
  }

  try {
    await Promise.all(jobs.map((job) => jobStore.enqueue(job)));
  } catch (err) {
    logger.error({ err, count: jobs.length }, 'job batch failed to enqueue');
    res.status(503).json({ error: 'the batch could not be enqueued' });
    return;
  }

  logger.info({ count: jobs.length }, 'job batch enqueued');
  res.json({ status: 'done', enqueued: jobs.length });
}

export const jobsRouter = Router();
jobsRouter.post('/jobs/batch', enqueueBatch);
```

`Promise.all` rejects at the first failure while the other saves carry on, so a 503 can follow a partly stored batch. If clients retry, `Promise.allSettled` lets the reply list which jobs failed. A `for...of` loop with `await` is also correct; it saves one job at a time, in order.

### Takeaways
- `await` inside a callback waits only inside that callback. Ask who awaits the callback's promise.
- `forEach`, timers and event listeners ignore what a callback returns, so an `async` callback there is fire-and-forget.
- Reply after the work you report, and route every rejection to a response or a log.

### Go deeper
- MDN Web Docs, "Array.prototype.forEach()", on why it does not wait for promises.
- Node.js documentation, "Command-line API", the `--unhandled-rejections` option.
