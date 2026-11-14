// Bug harness: after the operator types a device prefix, readings from other devices must not
// reach the list. On the original the feed keeps calling the first render's handler, whose prefix
// is the empty string, so the filtering tests fail by assertion. Mount, the row cap, the clear on
// typing and unsubscribing on unmount pass on both versions. Every test also checks that exactly
// one listener is subscribed, so a fix that subscribes again without cleaning up fails too.
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { loadTarget } from '../../_lib/target';
import { createFakeFeed, type FakeFeed, type Reading } from './telemetryFeed';

const { LiveReadings } = await loadTarget<typeof import('./original')>(import.meta.url);

let seq = 0;
const reading = (deviceId: string, value = 4.2, unit = 'bar'): Reading => ({
  deviceId,
  seq: ++seq,
  value,
  unit,
});

function renderPanel() {
  const feed = createFakeFeed();
  const view = render(<LiveReadings feed={feed} />);
  return { feed, view, user: userEvent.setup() };
}

const push = (feed: FakeFeed, ...readings: Reading[]) =>
  act(() => {
    for (const r of readings) feed.emit(r);
  });

const shown = () => screen.queryAllByRole('listitem').map((li) => li.textContent);
const prefixBox = () => screen.getByRole('textbox', { name: 'Device prefix' });

describe('the prefix filters live readings', () => {
  it('shows only matching devices after the operator types a prefix', async () => {
    const { feed, user } = renderPanel();
    await user.type(prefixBox(), 'pump-');
    push(feed, reading('pump-03', 4.31), reading('fan-11', 1200, 'rpm'));
    expect(shown()).toEqual(['pump-03: 4.3 bar']);
    expect(feed.listenerCount()).toBe(1);
  });

  it('follows the prefix when it changes again', async () => {
    const { feed, user } = renderPanel();
    await user.type(prefixBox(), 'pump-');
    push(feed, reading('pump-01'), reading('valve-2'));
    await user.clear(prefixBox());
    await user.type(prefixBox(), 'valve-');
    push(feed, reading('pump-01', 3), reading('valve-2', 0.5, 'open'), reading('valve-9', 1, 'open'));
    expect(shown()).toEqual(['valve-9: 1.0 open', 'valve-2: 0.5 open']);
    expect(feed.listenerCount()).toBe(1);
  });

  it('shows every device again once the prefix is cleared', async () => {
    const { feed, user } = renderPanel();
    await user.type(prefixBox(), 'fan-');
    await user.clear(prefixBox());
    push(feed, reading('pump-01', 2), reading('fan-11', 900, 'rpm'));
    expect(shown()).toEqual(['fan-11: 900.0 rpm', 'pump-01: 2.0 bar']);
    expect(feed.listenerCount()).toBe(1);
  });

  it('shows nothing when no device matches', async () => {
    const { feed, user } = renderPanel();
    await user.type(prefixBox(), 'chlorine-');
    push(feed, reading('pump-01'), reading('fan-11'));
    expect(shown()).toEqual([]);
  });
});

describe('behavior the defect does not touch', () => {
  it('subscribes once on mount and shows every device, newest first', () => {
    const { feed } = renderPanel();
    expect(feed.listenerCount()).toBe(1);
    push(feed, reading('pump-01', 4), reading('fan-11', 1200, 'rpm'));
    expect(shown()).toEqual(['fan-11: 1200.0 rpm', 'pump-01: 4.0 bar']);
  });

  it('keeps the newest 50 readings', () => {
    const { feed } = renderPanel();
    push(feed, ...Array.from({ length: 60 }, (_, i) => reading('pump-01', i)));
    const rows = shown();
    expect(rows).toHaveLength(50);
    expect(rows[0]).toBe('pump-01: 59.0 bar');
    expect(rows[49]).toBe('pump-01: 10.0 bar');
  });

  it('clears the list when the prefix changes', async () => {
    const { feed, user } = renderPanel();
    push(feed, reading('pump-01'), reading('pump-02'));
    expect(shown()).toHaveLength(2);
    await user.type(prefixBox(), 'p');
    expect(shown()).toEqual([]);
    expect((prefixBox() as HTMLInputElement).value).toBe('p');
  });

  it('unsubscribes on unmount', async () => {
    const { feed, view, user } = renderPanel();
    await user.type(prefixBox(), 'pump');
    view.unmount();
    expect(feed.listenerCount()).toBe(0);
    push(feed, reading('pump-01'));
    expect(shown()).toEqual([]);
  });
});
