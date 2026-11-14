// Clean-trap harness for the event enricher. The snippet zips Promise.all results by index, which
// looks as if it depends on the services answering in order. Both lookups are mocked with promises
// the test settles by hand, in every order a real network could produce, and every event must still
// get its own account and campaign. The rest pins the choices the review discusses: one account
// lookup per distinct id, unknown accounts as 'unknown', the batch cap, fail-fast on a rejected
// lookup, and events copied rather than mutated.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadTarget } from '../../_lib/target';
import { lookupAccount } from './accounts.js';
import { lookupCampaign } from './campaigns.js';

vi.mock('./accounts.js', () => ({ lookupAccount: vi.fn() }));
vi.mock('./campaigns.js', () => ({ lookupCampaign: vi.fn() }));

interface RawEvent {
  id: string;
  accountId: string;
  campaignId?: string | null;
}
interface Enricher {
  enrichEvents(events: RawEvent[]): Promise<Array<Record<string, unknown>>>;
}

const { enrichEvents } = await loadTarget<Enricher>(import.meta.url);

interface Pending {
  id: string;
  resolve(value: unknown): void;
  reject(reason: unknown): void;
}

const accountCalls: Pending[] = [];
const campaignCalls: Pending[] = [];

function deferredMock(calls: Pending[]) {
  return (id: string) =>
    new Promise((resolve, reject) => {
      calls.push({ id, resolve, reject });
    });
}

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

const ACCOUNTS: Record<string, { plan: string; country: string }> = {
  'acc-1': { plan: 'team', country: 'DE' },
  'acc-2': { plan: 'free', country: 'BR' },
  'acc-3': { plan: 'enterprise', country: 'JP' },
};
const CAMPAIGNS: Record<string, { name: string }> = {
  'cmp-a': { name: 'Spring launch' },
  'cmp-b': { name: 'Partner webinar' },
};

const batch: RawEvent[] = [
  { id: 'e1', accountId: 'acc-1', campaignId: 'cmp-a' },
  { id: 'e2', accountId: 'acc-2', campaignId: null },
  { id: 'e3', accountId: 'acc-3', campaignId: 'cmp-b' },
  { id: 'e4', accountId: 'acc-1' },
  { id: 'e5', accountId: 'acc-2', campaignId: 'cmp-b' },
];
const expected = [
  { id: 'e1', accountId: 'acc-1', campaignId: 'cmp-a', plan: 'team', country: 'DE', campaign: 'Spring launch' },
  { id: 'e2', accountId: 'acc-2', campaignId: null, plan: 'free', country: 'BR', campaign: null },
  { id: 'e3', accountId: 'acc-3', campaignId: 'cmp-b', plan: 'enterprise', country: 'JP', campaign: 'Partner webinar' },
  { id: 'e4', accountId: 'acc-1', plan: 'team', country: 'DE', campaign: null },
  { id: 'e5', accountId: 'acc-2', campaignId: 'cmp-b', plan: 'free', country: 'BR', campaign: 'Partner webinar' },
];

const permutations = <T>(items: T[]): T[][] =>
  items.length <= 1
    ? [items]
    : items.flatMap((item, i) =>
        permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
      );

/** Runs one batch, answering account and campaign lookups in the given orders of call index. */
async function run(events: RawEvent[], accountOrder: number[], campaignOrder: number[]) {
  const result = enrichEvents(events);
  await turn();
  for (const i of accountOrder) {
    accountCalls[i].resolve(ACCOUNTS[accountCalls[i].id]);
    await turn();
  }
  await turn();
  for (const i of campaignOrder) {
    campaignCalls[i].resolve(CAMPAIGNS[campaignCalls[i].id]);
    await turn();
  }
  return result;
}

beforeEach(() => {
  accountCalls.length = 0;
  campaignCalls.length = 0;
  vi.mocked(lookupAccount).mockReset().mockImplementation(deferredMock(accountCalls) as never);
  vi.mocked(lookupCampaign).mockReset().mockImplementation(deferredMock(campaignCalls) as never);
});

describe('every event gets its own data, whatever order the services answer in', () => {
  it('in order', async () => {
    expect(await run(batch, [0, 1, 2], [0, 1, 2])).toEqual(expected);
  });

  it('in every order of account answers, with campaigns answered in reverse', async () => {
    for (const order of permutations([0, 1, 2])) {
      accountCalls.length = 0;
      campaignCalls.length = 0;
      expect(await run(batch, order, [2, 1, 0])).toEqual(expected);
    }
  });

  it('in every order of campaign answers', async () => {
    for (const order of permutations([0, 1, 2])) {
      accountCalls.length = 0;
      campaignCalls.length = 0;
      expect(await run(batch, [2, 0, 1], order)).toEqual(expected);
    }
  });
});

describe('choices the review discusses', () => {
  it('looks each account up once, in first-seen order, and each campaign once per event', async () => {
    await run(batch, [0, 1, 2], [0, 1, 2]);
    expect(accountCalls.map((c) => c.id)).toEqual(['acc-1', 'acc-2', 'acc-3']);
    expect(campaignCalls.map((c) => c.id)).toEqual(['cmp-a', 'cmp-b', 'cmp-b']);
  });

  it('marks an account the service does not know as unknown', async () => {
    const events = [{ id: 'e9', accountId: 'acc-404', campaignId: 'cmp-404' }];
    expect(await run(events, [0], [0])).toEqual([
      { id: 'e9', accountId: 'acc-404', campaignId: 'cmp-404', plan: 'unknown', country: null, campaign: null },
    ]);
  });

  it('returns an empty batch without calling either service', async () => {
    expect(await enrichEvents([])).toEqual([]);
    expect(lookupAccount).not.toHaveBeenCalled();
    expect(lookupCampaign).not.toHaveBeenCalled();
  });

  it('refuses more than 500 events before looking anything up', async () => {
    const events = Array.from({ length: 501 }, (_, i) => ({ id: `e${i}`, accountId: 'acc-1' }));
    await expect(enrichEvents(events)).rejects.toThrow(new RangeError('a batch holds at most 500 events'));
    expect(lookupAccount).not.toHaveBeenCalled();
  });

  it('fails the whole batch when one account lookup rejects', async () => {
    const result = enrichEvents(batch);
    const outcome = result.then(
      () => 'fulfilled',
      (err: Error) => err.message,
    );
    await turn();
    accountCalls[1].reject(new Error('account service unavailable'));
    accountCalls[0].resolve(ACCOUNTS['acc-1']);
    expect(await outcome).toBe('account service unavailable');
  });

  it('copies each event and leaves the caller array untouched', async () => {
    const events = batch.map((event) => ({ ...event }));
    const result = await run(events, [0, 1, 2], [0, 1, 2]);
    expect(events).toEqual(batch);
    expect(result[0]).not.toBe(events[0]);
  });
});
