// Bug harness for the sales report view-model. The fake API hands back a promise per call and lets
// the test settle each one by hand, in any order, as a real network does. Correct behavior: once
// every load has settled, the rows and the error belong to the latest filter the user chose. On the
// original, the load that settles last writes its rows or its error whatever filter is current, so
// the out-of-order tests fail. The rest pin what the missing check does not touch: in-order
// responses, the loading counter, failures of the current load, the setters and subscriptions.
import { describe, expect, it } from 'vitest';
import { loadTarget } from '../../_lib/target';
import type { ReportApi, ReportFilter, SalesRow } from './reportApi';

const { SalesReportViewModel } = await loadTarget<typeof import('./original')>(import.meta.url);

interface Call {
  filter: ReportFilter;
  resolve(rows: SalesRow[]): void;
  reject(reason: unknown): void;
}

function controlledApi() {
  const calls: Call[] = [];
  const api: ReportApi = {
    fetchSales(filter) {
      return new Promise<SalesRow[]>((resolve, reject) => {
        calls.push({ filter: { ...filter }, resolve, reject });
      });
    },
  };
  return { api, calls };
}

const march: ReportFilter = { from: '2026-03-01', to: '2026-03-31', region: null };
const aprilRows: SalesRow[] = [
  { day: '2026-04-01', region: 'north', orders: 40, revenue: 5200 },
  { day: '2026-04-02', region: 'south', orders: 35, revenue: 4100 },
];
const mayRows: SalesRow[] = [{ day: '2026-05-01', region: 'north', orders: 12, revenue: 1500 }];
const mayFilter = { from: '2026-05-01', to: '2026-05-31', region: null };

/** March is showing; the user picks April, then May, before April has answered. */
function aprilThenMay() {
  const { api, calls } = controlledApi();
  const vm = new SalesReportViewModel(api, march);
  const seen: unknown[] = [];
  vm.subscribe((state) => seen.push(state));
  const april = vm.setDateRange('2026-04-01', '2026-04-30');
  const may = vm.setDateRange('2026-05-01', '2026-05-31');
  return { vm, calls, seen, settled: () => Promise.allSettled([april, may]) };
}

describe('overlapping loads: the latest filter wins, whatever order the answers come in', () => {
  it('keeps the May rows when the April answer arrives after them', async () => {
    const { vm, calls, seen, settled } = aprilThenMay();
    expect(calls.map((c) => c.filter.from)).toEqual(['2026-04-01', '2026-05-01']);
    calls[1].resolve(mayRows);
    calls[0].resolve(aprilRows);
    await settled();
    expect(vm.current).toEqual({
      filter: mayFilter,
      rows: mayRows,
      totals: { orders: 12, revenue: 1500 },
      loading: false,
      error: null,
    });
    expect(seen[seen.length - 1]).toEqual(vm.current);
  });

  it('does not show the error of an abandoned load over the current rows', async () => {
    const { vm, calls, settled } = aprilThenMay();
    calls[1].resolve(mayRows);
    calls[0].reject(new Error('The report timed out'));
    await settled();
    expect(vm.current.error).toBeNull();
    expect(vm.current.rows).toEqual(mayRows);
    expect(vm.current.loading).toBe(false);
  });
});

describe('behavior the ordering does not touch', () => {
  it('shows the May rows when the answers come back in order', async () => {
    const { vm, calls, settled } = aprilThenMay();
    calls[0].resolve(aprilRows);
    calls[1].resolve(mayRows);
    await settled();
    expect(vm.current.filter).toEqual(mayFilter);
    expect(vm.current.rows).toEqual(mayRows);
    expect(vm.current.totals).toEqual({ orders: 12, revenue: 1500 });
  });

  it('loads one filter: filter at once, loading while pending, then rows and totals', async () => {
    const { api, calls } = controlledApi();
    const vm = new SalesReportViewModel(api, march);
    expect(vm.current).toEqual({
      filter: march,
      rows: [],
      totals: { orders: 0, revenue: 0 },
      loading: false,
      error: null,
    });
    const done = vm.setDateRange('2026-04-01', '2026-04-30');
    expect(vm.current.filter).toEqual({ from: '2026-04-01', to: '2026-04-30', region: null });
    expect(vm.current.loading).toBe(true);
    calls[0].resolve(aprilRows);
    await done;
    expect(vm.current.rows).toEqual(aprilRows);
    expect(vm.current.totals).toEqual({ orders: 75, revenue: 9300 });
    expect(vm.current.loading).toBe(false);
  });

  it('stays loading until every overlapping load has settled', async () => {
    const { vm, calls, settled } = aprilThenMay();
    calls[1].resolve(mayRows);
    await Promise.resolve();
    await Promise.resolve();
    expect(vm.current.loading).toBe(true);
    calls[0].resolve(aprilRows);
    await settled();
    expect(vm.current.loading).toBe(false);
  });

  it('reports a failure of the current load and clears it on the next load', async () => {
    const { api, calls } = controlledApi();
    const vm = new SalesReportViewModel(api, march);
    const first = vm.refresh();
    calls[0].reject(new Error('The report timed out'));
    await first;
    expect(vm.current.error).toBe('The report timed out');
    expect(vm.current.loading).toBe(false);

    const second = vm.refresh();
    expect(vm.current.error).toBeNull();
    calls[1].reject('socket hang up');
    await second;
    expect(vm.current.error).toBe('The report could not be loaded');
  });

  it('changes one part of the filter at a time and refreshes with the current filter', async () => {
    const { api, calls } = controlledApi();
    const vm = new SalesReportViewModel(api, march);
    const region = vm.setRegion('north');
    calls[0].resolve([]);
    await region;
    const refresh = vm.refresh();
    calls[1].resolve([]);
    await refresh;
    expect(calls.map((c) => c.filter)).toEqual([
      { ...march, region: 'north' },
      { ...march, region: 'north' },
    ]);
  });

  it('publishes the current state on subscribe and stops after unsubscribe', async () => {
    const { api, calls } = controlledApi();
    const vm = new SalesReportViewModel(api, march);
    const seen: Array<{ loading: boolean }> = [];
    const unsubscribe = vm.subscribe((state) => seen.push(state));
    expect(seen).toEqual([vm.current]);
    const done = vm.refresh();
    expect(seen[seen.length - 1]?.loading).toBe(true);
    unsubscribe();
    const count = seen.length;
    calls[0].resolve(mayRows);
    await done;
    expect(seen).toHaveLength(count);
  });
});
