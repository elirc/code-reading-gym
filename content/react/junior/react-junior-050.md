---
id: react-junior-050
title: Order list rows
headline: A clickable div replaced the only control a keyboard could reach
lang: react
level: junior
kind: bug
topic: fundamentals
tags: [keyboard-access, clickable-div, native-button, event-bubbling]
smells: []
refactorings: []
bug_class: keyboard-inaccessible
domain: shipping
context: Orders page of a shipping dashboard for small merchants. The page renders this list and opens the order drawer when `onOpen` is called.
est_minutes: 5
format: diff
pr_description: "Design feedback: people expect the whole order row to open the order, not just the small View button at the end. The row is now the click target and shows a chevron, and the View button is gone. Tracking links still open the carrier page without opening the order."
path: react-ui
notice_first: L36-37
---

## Code

```tsx base
export interface OrderSummary {
  id: string;
  number: string;
  recipientName: string;
  status: 'awaiting_pickup' | 'in_transit' | 'delivered' | 'exception';
  eta: string | null;
  trackingUrl: string | null;
}

type Props = {
  orders: OrderSummary[];
  onOpen: (orderId: string) => void;
};

const STATUS_LABEL: Record<OrderSummary['status'], string> = {
  awaiting_pickup: 'Awaiting pickup',
  in_transit: 'In transit',
  delivered: 'Delivered',
  exception: 'Delivery problem',
};

const etaFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

export function OrderList({ orders, onOpen }: Props) {
  if (orders.length === 0) {
    return <p className="order-list-empty">No orders yet.</p>;
  }
  return (
    <ul className="order-list" aria-label="Orders">
      {orders.map((order) => (
        <li key={order.id} className="order-row">
          <span className="order-number">#{order.number}</span>
          <span className="order-recipient">{order.recipientName}</span>
          <span className={`order-status order-status-${order.status}`}>
            {STATUS_LABEL[order.status]}
          </span>
          <span className="order-eta">
            {order.eta ? `Due ${etaFormat.format(new Date(order.eta))}` : 'No estimate'}
          </span>
          {order.trackingUrl && (
            <a href={order.trackingUrl} target="_blank" rel="noreferrer">
              Track parcel
            </a>
          )}
          <button type="button" onClick={() => onOpen(order.id)}>
            View order #{order.number}
          </button>
        </li>
      ))}
    </ul>
  );
}
```

```tsx
export interface OrderSummary {
  id: string;
  number: string;
  recipientName: string;
  status: 'awaiting_pickup' | 'in_transit' | 'delivered' | 'exception';
  eta: string | null;
  trackingUrl: string | null;
}

type Props = {
  orders: OrderSummary[];
  onOpen: (orderId: string) => void;
};

const STATUS_LABEL: Record<OrderSummary['status'], string> = {
  awaiting_pickup: 'Awaiting pickup',
  in_transit: 'In transit',
  delivered: 'Delivered',
  exception: 'Delivery problem',
};

const etaFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

export function OrderList({ orders, onOpen }: Props) {
  if (orders.length === 0) {
    return <p className="order-list-empty">No orders yet.</p>;
  }
  return (
    <ul className="order-list" aria-label="Orders">
      {orders.map((order) => (
        <li key={order.id}>
          <div className="order-row" onClick={() => onOpen(order.id)}>
            <span className="order-number">#{order.number}</span>
            <span className="order-recipient">{order.recipientName}</span>
            <span className={`order-status order-status-${order.status}`}>
              {STATUS_LABEL[order.status]}
            </span>
            <span className="order-eta">
              {order.eta ? `Due ${etaFormat.format(new Date(order.eta))}` : 'No estimate'}
            </span>
            {order.trackingUrl && (
              <a
                href={order.trackingUrl}
                target="_blank"
                rel="noreferrer"
                onClick={(event) => event.stopPropagation()}
              >
                Track parcel
              </a>
            )}
            <span className="order-chevron" aria-hidden="true">
              ›
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
```

## Questions

### Q1 mcq
The list shows three orders; the first and the third have a tracking link. A keyboard user starts above the list and presses Tab repeatedly. Which elements in the list receive focus?
- [ ] Each row, then its tracking link where it has one
  why: Assumes a row with a click handler joins the Tab order the way a button does.
- [x] Only the two "Track parcel" links
  why: A link with an `href` is focusable; a `div` is not, whatever handlers it carries.
- [ ] Each row, and none of the links
  why: Supposes `stopPropagation` removes the links from the Tab order; it only changes where a click travels.
- [ ] Nothing inside the list
  why: Treats the row as one inert block and misses that real links inside it stay focusable.
> Only elements that are focusable by nature (links with an `href`, buttons, form fields) or that opt in with `tabIndex` join the Tab order. The row is a `div` with an `onClick`, so Tab skips it, and the only stops in the list are the two links. Pressing Enter on a link follows the link; nothing in the list opens an order from the keyboard.

### Q2 line
Which line decides what a user has to activate to open an order?
answer: 37
> Line 37 puts the `onClick` that calls `onOpen` on a `div`, and nothing else in the row calls it. Which element carries that handler decides who can use it: on a `button` it works from a mouse, a keyboard and a screen reader, while on a `div` it works from a pointer only.

### Q3 multi
With a mouse, which of these call `onOpen` for the order in that row?
- [x] Clicking the recipient's name
  why: The click starts on the `span` and bubbles up to the row's `onClick`.
- [x] Clicking the chevron at the end of the row
  why: `aria-hidden` hides the chevron from assistive technology only; its clicks still bubble to the row.
- [ ] Clicking "Track parcel" on a row that has one
  why: The link's own handler stops the click before it reaches the row.
> A click is delivered to the element under the pointer and then bubbles through every ancestor, so any child of the row, visible text or decoration, ends up at the row's handler. The tracking link is the exception because its handler calls `stopPropagation()`.

## Review

- L37 | bug | A `div` with `onClick` works for pointers only: Tab skips it, Enter and Space do nothing, and a screen reader announces its text, not something to press. The View button the PR removed was the keyboard path, so keyboard users can no longer open any order. Make the row a `<button type="button">` and move the tracking link beside it.
- L46-55 | design | The link sits inside the clickable row, which is why it needs `stopPropagation` to avoid opening the order as well. A link cannot go inside a button, so once the row is a button the link moves out next to it and this handler is no longer needed.
- L56-58 | praise | Marking the decorative chevron `aria-hidden` stops screen readers from reading a quotation-mark character on every row. Keep it inside the button when the row becomes one.
- L15-20 | praise | Typing the labels as `Record<OrderSummary['status'], string>` means a new status cannot ship without a label: the build fails until someone writes one.

## Write-up

### What to notice
When a PR changes how something is opened, list every way a user could open it before and after. Before, each row had a `<button>`. After, the button is gone and the only handler left is the `onClick` on line 37, on a `div`.

Ask three questions of any element that has a click handler. Can Tab reach it? Do Enter and Space activate it? What does a screen reader call it? A `button` answers yes, yes and "button". A `div` answers no, no and nothing, because `onClick` on a `div` fires only for a pointer.

The links on line 46 make this easy to miss. A quick keyboard check moves focus through the list and looks fine; it just never lands on anything that opens an order.

### Why it matters
Opening an order is the main thing this page is for. People who cannot use a mouse, and people who simply prefer the keyboard, now cannot do it at all. Nothing errors, and the page looks the same to the sighted mouse user who reviews the PR, so the first report comes from a customer.

Tests can show the problem early. A Testing Library query such as `getByRole('button', { name: /#1043/ })` finds nothing here. When a test cannot find a control by its role, assistive technology cannot find it either.

### Fixed version
The row's content becomes a real button, so it stays one large click target, as design asked. The tracking link moves out beside the button, because a link may not sit inside a button, and `stopPropagation` is no longer needed. A screen reader announces a button named by the row's text, starting with the order number.

```tsx
export interface OrderSummary {
  id: string;
  number: string;
  recipientName: string;
  status: 'awaiting_pickup' | 'in_transit' | 'delivered' | 'exception';
  eta: string | null;
  trackingUrl: string | null;
}

type Props = {
  orders: OrderSummary[];
  onOpen: (orderId: string) => void;
};

const STATUS_LABEL: Record<OrderSummary['status'], string> = {
  awaiting_pickup: 'Awaiting pickup',
  in_transit: 'In transit',
  delivered: 'Delivered',
  exception: 'Delivery problem',
};

const etaFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

export function OrderList({ orders, onOpen }: Props) {
  if (orders.length === 0) {
    return <p className="order-list-empty">No orders yet.</p>;
  }
  return (
    <ul className="order-list" aria-label="Orders">
      {orders.map((order) => (
        <li key={order.id} className="order-row">
          <button type="button" className="order-open" onClick={() => onOpen(order.id)}>
            <span className="order-number">#{order.number}</span>
            <span className="order-recipient">{order.recipientName}</span>
            <span className={`order-status order-status-${order.status}`}>
              {STATUS_LABEL[order.status]}
            </span>
            <span className="order-eta">
              {order.eta ? `Due ${etaFormat.format(new Date(order.eta))}` : 'No estimate'}
            </span>
            <span className="order-chevron" aria-hidden="true">
              ›
            </span>
          </button>
          {order.trackingUrl && (
            <a href={order.trackingUrl} target="_blank" rel="noreferrer">
              Track parcel
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
```

Adding `role="button"`, `tabIndex={0}` and a key handler to the `div` can work too, but it rebuilds by hand what a `button` does for free, and each missing piece breaks one group of users.

### Takeaways
- If something can be clicked, it should be a `button` or a link. A `div` with `onClick` is for pointers only.
- Check every new click handler with three questions: can Tab reach it, do Enter and Space work, and what will a screen reader call it?
- When a PR removes a control, ask what it was the only way to do.
- Query by role in tests. A control the test cannot find by role is one that assistive technology cannot find either.

### Go deeper
- WAI-ARIA Authoring Practices Guide, "Button Pattern".
- WCAG 2.2, Success Criterion 2.1.1 "Keyboard".
- Testing Library docs, "About Queries", the section on query priority.
