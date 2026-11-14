// Bug harness for a diff exercise. The PR's rows open an order on a mouse click only; these tests
// drive the list the way a keyboard user and a role query do, and fail by assertion when no
// control exists. Pointer behavior, the tracking links and the empty state pass on both versions,
// so a fix cannot regress them. A fix that adds only `tabIndex` or only `role="button"` to the div,
// handles Enter but not Space, or wraps the tracking link inside the new control (where its Enter
// key bubbles up and opens the order) still fails here.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadTarget } from '../../_lib/target';
import type { OrderSummary } from './original';

const { OrderList } = await loadTarget<typeof import('./original')>(import.meta.url);

const ORDERS: OrderSummary[] = [
  {
    id: 'ord_1',
    number: '1042',
    recipientName: 'Ada Okafor',
    status: 'in_transit',
    eta: '2026-11-17T00:00:00Z',
    trackingUrl: 'https://carrier.example/track/1042',
  },
  {
    id: 'ord_2',
    number: '1043',
    recipientName: 'Ben Ito',
    status: 'awaiting_pickup',
    eta: null,
    trackingUrl: null,
  },
  {
    id: 'ord_3',
    number: '1044',
    recipientName: 'Chloe Martin',
    status: 'exception',
    eta: '2026-11-10T00:00:00Z',
    trackingUrl: 'https://carrier.example/track/1044',
  },
];

// jsdom cannot navigate; cancel link activation so following "Track parcel" stays a no-op.
const cancelNavigation = (event: Event) => event.preventDefault();
beforeEach(() => window.addEventListener('click', cancelNavigation, true));
afterEach(() => window.removeEventListener('click', cancelNavigation, true));

function renderList() {
  const onOpen = vi.fn();
  render(<OrderList orders={ORDERS} onOpen={onOpen} />);
  return { onOpen, user: userEvent.setup() };
}

/** The list item that shows `text`. */
const rowOf = (text: string) => screen.getByText(text).closest('li');

/** Press Tab until focus is inside `row`; returns whether it got there within `max` presses. */
async function tabInto(user: ReturnType<typeof userEvent.setup>, row: Element | null, max = 8) {
  for (let i = 0; i < max; i++) {
    await user.tab();
    const focused = document.activeElement;
    if (row && focused && focused !== document.body && row.contains(focused) && focused.tagName !== 'A') {
      return true;
    }
  }
  return false;
}

describe('keyboard and assistive technology', () => {
  it('exposes one button per order, named with its order number', () => {
    renderList();
    for (const order of ORDERS) {
      // A vitest matcher, not jest-dom: its failure is an AssertionError the runner counts as one.
      expect(screen.queryAllByRole('button', { name: new RegExp(`#${order.number}(?!\\d)`) })).toHaveLength(1);
    }
  });

  it('opens the first order with Tab then Enter', async () => {
    const { onOpen, user } = renderList();
    await user.tab();
    await user.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('ord_1');
  });

  it('opens an order reached with Tab when Space is pressed', async () => {
    const { onOpen, user } = renderList();
    expect(await tabInto(user, rowOf('Ben Ito'))).toBe(true);
    await user.keyboard(' ');
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('ord_2');
  });
});

describe('behavior the change does not touch', () => {
  it('opens an order when its row content is clicked', async () => {
    const { onOpen, user } = renderList();
    await user.click(screen.getByText('Ben Ito'));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('ord_2');
    await user.click(screen.getByText('Delivery problem'));
    expect(onOpen).toHaveBeenLastCalledWith('ord_3');
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it('follows a tracking link without opening the order', async () => {
    const { onOpen, user } = renderList();
    const links = screen.getAllByRole('link', { name: 'Track parcel' });
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      'https://carrier.example/track/1042',
      'https://carrier.example/track/1044',
    ]);
    for (const link of links) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noreferrer');
    }
    await user.click(links[0]!);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('keeps each tracking link its own control, outside anything that opens the order', async () => {
    const { onOpen, user } = renderList();
    const links = screen.getAllByRole('link', { name: 'Track parcel' });
    for (const link of links) {
      // A link nested in a button (or a role="button" element) is invalid and hidden from some readers.
      expect(link.closest('button, [role="button"]')).toBeNull();
    }
    links[1]!.focus();
    await user.keyboard('{Enter}');
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('shows each order with its status and due date', () => {
    renderList();
    const first = rowOf('Ada Okafor');
    expect(first).toHaveTextContent('#1042');
    expect(first).toHaveTextContent('In transit');
    expect(first).toHaveTextContent(/Due Tue,? 17 Nov/);
    expect(rowOf('Ben Ito')).toHaveTextContent('Awaiting pickup');
    expect(rowOf('Ben Ito')).toHaveTextContent('No estimate');
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('shows a message instead of an empty list', () => {
    render(<OrderList orders={[]} onOpen={vi.fn()} />);
    expect(screen.getByText('No orders yet.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});
