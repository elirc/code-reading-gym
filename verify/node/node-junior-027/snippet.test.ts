// Bug harness for the batch route. `post` calls the exported handler the way Express 5 does: a
// rejected handler promise is turned into a 500 by the error handler. The fake store finishes each
// save one event-loop turn after it is called, as a real database round trip would, and the fake
// response records how many jobs were stored at the moment the reply was sent.
//
// On the original, two tests fail by assertion: the reply goes out with nothing stored yet, and a
// failed save is answered "done" and escapes as an unhandled rejection. The rest pin behavior the
// bug does not touch: what gets stored, and the requests refused before anything is stored.
import type { Request, Response } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadTarget } from '../../_lib/target';
import { captureUnhandled } from '../../_lib/unhandled';
import { jobStore } from './jobStore.js';

interface Snippet {
  enqueueBatch(req: Request, res: Response): unknown;
}

const mod = await loadTarget<Snippet>(import.meta.url);

interface Reply {
  status: number;
  body: unknown;
  storedWhenSent: number;
}

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

/** A store whose saves each take one turn; the save with index `failAt` rejects instead. */
function slowStore(failAt?: number): unknown[] {
  const stored: unknown[] = [];
  let calls = 0;
  vi.spyOn(jobStore, 'enqueue').mockImplementation(async (job: unknown) => {
    const n = calls++;
    await turn();
    if (n === failAt) throw new Error('connection reset by the queue database');
    stored.push(job);
  });
  return stored;
}

async function post(body: unknown, stored: unknown[]): Promise<Reply | undefined> {
  let reply: Reply | undefined;
  let status = 200;
  const res = {
    status(code: number) {
      status = code;
      return res;
    },
    json(payload: unknown) {
      reply ??= { status, body: payload, storedWhenSent: stored.length };
      return res;
    },
  };
  try {
    await mod.enqueueBatch({ body } as Request, res as unknown as Response);
  } catch {
    res.status(500).json({ error: 'Internal Server Error' });
  }
  // A handler may also reply from a callback after it returns; give it a few turns.
  for (let i = 0; i < 10 && reply === undefined; i++) await turn();
  return reply;
}

const threeJobs = [
  { type: 'send-email', payload: { to: 'ops@example.com' } },
  { type: 'resize-image', payload: { key: 'img/42.png' }, priority: 'high' },
  { type: 'export-report', runAt: '2026-03-01T09:00:00Z' },
];

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a valid batch', () => {
  it('is answered only after every job has been stored', async () => {
    const stored = slowStore();
    const reply = await post({ jobs: threeJobs }, stored);
    expect(reply).toEqual({ status: 200, body: { status: 'done', enqueued: 3 }, storedWhenSent: 3 });
  });

  it('stores every job, parsed, with the defaults filled in', async () => {
    const stored = slowStore();
    await post({ jobs: threeJobs }, stored);
    for (let i = 0; i < 10 && stored.length < 3; i++) await turn();
    expect(stored).toEqual([
      { type: 'send-email', payload: { to: 'ops@example.com' }, priority: 'normal', runAt: null },
      { type: 'resize-image', payload: { key: 'img/42.png' }, priority: 'high', runAt: null },
      {
        type: 'export-report',
        payload: {},
        priority: 'normal',
        runAt: new Date('2026-03-01T09:00:00Z'),
      },
    ]);
  });
});

describe('a batch whose second save fails', () => {
  it('is answered with a server error, and the failure does not escape unhandled', async () => {
    const stored = slowStore(1);
    const { result, rejections } = await captureUnhandled(() => post({ jobs: threeJobs }, stored), 5);
    expect(rejections).toEqual([]);
    expect(result?.status).toBeGreaterThanOrEqual(500);
    expect(result?.body).not.toMatchObject({ status: 'done' });
  });
});

describe('requests refused before anything is stored', () => {
  const cases: Array<[string, unknown, number, unknown]> = [
    ['no body', undefined, 400, { error: 'jobs must be a non-empty array' }],
    ['jobs missing', {}, 400, { error: 'jobs must be a non-empty array' }],
    ['jobs empty', { jobs: [] }, 400, { error: 'jobs must be a non-empty array' }],
    ['jobs not an array', { jobs: 'send-email' }, 400, { error: 'jobs must be a non-empty array' }],
    [
      'too many jobs',
      { jobs: Array.from({ length: 201 }, () => ({ type: 'send-email' })) },
      413,
      { error: 'a batch holds at most 200 jobs' },
    ],
    ['an item that is not an object', { jobs: [null] }, 400, { error: 'jobs[0] must be an object' }],
    [
      'an unknown type in the second item',
      { jobs: [{ type: 'send-email' }, { type: 'mine-coins' }] },
      400,
      { error: 'jobs[1].type must be one of send-email, resize-image, export-report' },
    ],
    [
      'an unknown priority',
      { jobs: [{ type: 'send-email', priority: 'urgent' }] },
      400,
      { error: 'jobs[0].priority must be one of low, normal, high' },
    ],
    [
      'an unparsable runAt',
      { jobs: [{ type: 'send-email', runAt: 'soon' }] },
      400,
      { error: 'jobs[0].runAt is not a valid date' },
    ],
  ];

  for (const [name, body, status, payload] of cases) {
    it(name, async () => {
      const stored = slowStore();
      const reply = await post(body, stored);
      expect(reply).toEqual({ status, body: payload, storedWhenSent: 0 });
      expect(jobStore.enqueue).not.toHaveBeenCalled();
    });
  }

  it('passes an unexpected error to the error handler instead of answering 400', async () => {
    const stored = slowStore();
    const broken = {
      get type(): string {
        throw new TypeError('payload proxy revoked');
      },
    };
    const reply = await post({ jobs: [broken] }, stored);
    expect(reply?.status).toBe(500);
    expect(jobStore.enqueue).not.toHaveBeenCalled();
  });
});
