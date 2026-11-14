// Bug harness for the stay quote. A stay from arrival to departure is charged for the nights slept:
// the arrival date is a night, the departure date is not. On the original the loop also visits the
// departure day, so every count and price below is one night high and the minimum stay admits a stay
// one night short of it. The last block pins what the bound does not touch: refused empty or
// reversed stays, and nights that start on the arrival date at UTC midnight.
import { describe, expect, it } from 'vitest';
import { loadTarget } from '../../_lib/target';

const { nightsBetween, quoteStay } = await loadTarget<typeof import('./original')>(import.meta.url);

const plan = { weeknight: 120, weekend: 150, cleaningFee: 40, minimumNights: 2 };
const isoDays = (nights: Date[]) => nights.map((night) => night.toISOString().slice(0, 10));

describe('a stay is counted and charged by the nights slept', () => {
  it('counts a one-night stay as one night', () => {
    expect(isoDays(nightsBetween('2026-11-10', '2026-11-11'))).toEqual(['2026-11-10']);
  });

  it('lists every night from the arrival up to the night before departure', () => {
    expect(isoDays(nightsBetween('2026-11-06', '2026-11-09'))).toEqual([
      '2026-11-06',
      '2026-11-07',
      '2026-11-08',
    ]);
  });

  it('prices Friday to Sunday as two weekend nights', () => {
    expect(quoteStay('2026-11-06', '2026-11-08', plan)).toEqual({
      nights: 2,
      lodging: 300,
      total: 340,
    });
  });

  it('counts across the end of a month and a year', () => {
    expect(nightsBetween('2026-12-30', '2027-01-02')).toHaveLength(3);
    expect(nightsBetween('2028-02-28', '2028-03-01')).toHaveLength(2);
  });

  it('counts a stay over the end of daylight saving time in whole days', () => {
    expect(isoDays(nightsBetween('2026-10-24', '2026-10-26'))).toEqual(['2026-10-24', '2026-10-25']);
  });

  it('accepts a stay of exactly the minimum', () => {
    expect(quoteStay('2026-11-10', '2026-11-12', plan)).toEqual({
      nights: 2,
      lodging: 240,
      total: 280,
    });
  });

  it('refuses a stay one night shorter than the minimum', () => {
    expect(() => quoteStay('2026-11-10', '2026-11-11', plan)).toThrow(
      new RangeError('stays here are at least 2 nights'),
    );
    expect(() => quoteStay('2026-11-06', '2026-11-08', { ...plan, minimumNights: 3 })).toThrow(
      RangeError,
    );
  });
});

describe('behavior the loop bound does not touch', () => {
  it('refuses a departure on or before the arrival', () => {
    const error = new RangeError('departure must be after arrival');
    expect(() => nightsBetween('2026-11-10', '2026-11-10')).toThrow(error);
    expect(() => nightsBetween('2026-11-10', '2026-11-09')).toThrow(error);
    expect(() => quoteStay('2027-01-01', '2026-12-31', plan)).toThrow(error);
  });

  it('starts the first night on the arrival date at UTC midnight', () => {
    const [first] = nightsBetween('2026-11-06', '2026-11-09');
    expect(first?.toISOString()).toBe('2026-11-06T00:00:00.000Z');
    expect(first?.getUTCDay()).toBe(5);
  });
});
