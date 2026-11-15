---
id: react-mid-074
title: Draft invoice editor
headline: The page saves, totals and resets line items that live inside its child
lang: react
level: mid
kind: smell
topic: refactoring
tags: [imperative-handle, state-ownership, derived-state, controlled-component]
smells: [Insider Trading]
refactorings: [Lift State Up]
bug_class: null
domain: billing-invoices
context: Billing screen where an account manager adjusts the quantities on a draft invoice before it is sent. `onSave` writes the draft through the billing API.
est_minutes: 7
format: multi-file
path: react-ui
notice_first: L15-16
---

## Code

```tsx file=InvoiceEditor.tsx
import { useRef, useState } from 'react';
import { type LineItem, formatCents, subtotalCents } from './invoiceMath';
import { LineItemsForm, type LineItemsHandle } from './LineItemsForm';

export interface DraftInvoice {
  number: string;
  currency: string;
  taxRatePercent: number;
  lines: LineItem[];
}

type Props = { invoice: DraftInvoice; onSave: (lines: LineItem[]) => Promise<void> };

export function InvoiceEditor({ invoice, onSave }: Props) {
  const linesRef = useRef<LineItemsHandle>(null);
  const [subtotal, setSubtotal] = useState(() => subtotalCents(invoice.lines));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tax = Math.round((subtotal * invoice.taxRatePercent) / 100);
  const money = (cents: number) => formatCents(cents, invoice.currency);

  async function save() {
    const lines = linesRef.current?.getLines() ?? invoice.lines;
    setSaving(true);
    setError(null);
    try {
      await onSave(lines.filter((line) => line.quantity > 0));
    } catch {
      setError('The draft could not be saved. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label={`Invoice ${invoice.number}`}>
      <LineItemsForm ref={linesRef} initialLines={invoice.lines} onSubtotalChange={setSubtotal} />
      <dl>
        <dt>Subtotal</dt>
        <dd>{money(subtotal)}</dd>
        <dt>Tax ({invoice.taxRatePercent}%)</dt>
        <dd>{money(tax)}</dd>
        <dt>Total</dt>
        <dd>{money(subtotal + tax)}</dd>
      </dl>
      {error && <p role="alert">{error}</p>}
      <button type="button" onClick={() => linesRef.current?.resetLines()}>
        Discard changes
      </button>
      <button type="button" onClick={save} disabled={saving}>
        {saving ? 'Saving…' : 'Save draft'}
      </button>
    </section>
  );
}
```

```tsx file=LineItemsForm.tsx
import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import { type LineItem, subtotalCents } from './invoiceMath';

export interface LineItemsHandle {
  getLines(): LineItem[];
  resetLines(): void;
}

type Props = { initialLines: LineItem[]; onSubtotalChange: (cents: number) => void };

export const LineItemsForm = forwardRef<LineItemsHandle, Props>(function LineItemsForm(
  { initialLines, onSubtotalChange },
  ref,
) {
  const [lines, setLines] = useState(initialLines);

  useImperativeHandle(
    ref,
    () => ({ getLines: () => lines, resetLines: () => setLines(initialLines) }),
    [lines, initialLines],
  );

  useEffect(() => {
    onSubtotalChange(subtotalCents(lines));
  }, [lines, onSubtotalChange]);

  return (
    <fieldset>
      <legend>Line items</legend>
      {lines.map((line) => (
        <label key={line.id}>
          {line.description}
          <input
            type="number"
            min={0}
            value={line.quantity}
            onChange={(event) => {
              const quantity = Math.max(0, Math.trunc(event.target.valueAsNumber) || 0);
              setLines((current) =>
                current.map((l) => (l.id === line.id ? { ...l, quantity } : l)),
              );
            }}
          />
        </label>
      ))}
    </fieldset>
  );
});
```

```typescript file=invoiceMath.ts
export interface LineItem {
  id: string;
  description: string;
  quantity: number;
  unitPriceCents: number;
}

export function subtotalCents(lines: LineItem[]): number {
  return lines.reduce((sum, line) => sum + line.quantity * line.unitPriceCents, 0);
}

export function formatCents(cents: number, currency: string): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
}
```

## Review

- L23 | smell | The editor saves line items it does not hold: it asks the child for them at the last moment through `getLines()`. Saving now depends on the form's internals, namely that it keeps the lines in state and that its handle is current. Hold `lines` in `InvoiceEditor` and pass them down; the save handler then reads its own state.
- L47 | smell | `resetLines()` reaches into the child and overwrites its state from outside. Once the editor owns the lines, discarding is `setLines(invoice.lines)` and the handle has nothing left to do.
- L16 | design | `subtotal` is a second copy of something the child already knows, kept in step by the effect on lines 78 to 80. It is computed from state, so it belongs in render: `subtotalCents(lines)` wherever the lines live.
- L78-80 | smell | An effect that reports a derived value to the parent is the child working around the fact that the parent cannot see the data. It also costs a render: the edit commits with stale totals, then the effect corrects them. Lifting the state removes the callback and the effect together.
- L93 | praise | Clamping to a whole, non-negative quantity at the input means every amount downstream stays in integer cents. Keep this line exactly as it is when the form becomes controlled.
- L111-117 | praise | Money stays in integer cents and becomes a string only in `formatCents`, at the edge. That is why the refactor can move state around without any rounding question.

## Write-up

### What to notice
With several files, read the boundary first: what crosses between them. Here, `useRef<LineItemsHandle>` on line 15, `forwardRef` and `useImperativeHandle` are the clue: the parent calls methods on its child.

Then list every channel the two components use. `getLines()` pulls the data up when the page saves. `resetLines()` pushes a command down. `onSubtotalChange` pushes a derived number up from an effect. All three are about one piece of data, the line items, and the editor is the component that saves them, totals them and resets them. The form only shows them and edits them. When one component does everything with some state except hold it, the state is in the wrong place.

You can skim `invoiceMath.ts` and the error handling in `save`. They are ordinary and play no part in the smell.

### Why it matters
Each new feature now has to cross the boundary in both files. An "Add line" button or a per-line discount means a new handle method, a new effect callback, and code in the editor that calls both, and the two must stay in step by convention. The editor cannot be tested or reused with any other form, because it reads its data through an interface that only `LineItemsForm` implements.

The fallback on line 23 shows how fragile the channel is. If the handle is ever missing, say because someone wraps the form in a component that does not forward its ref, `getLines()` is never called: the save quietly sends the invoice as it was loaded, and the account manager's edits are dropped without an error.

### Improved version
Behavior is preserved: the same totals after every edit, the same payload to `onSave`, the same discard, alert and saving state, and the caller's invoice is never modified. The one difference is invisible: totals now update in the same render as the edit instead of one render later. `LineItemsForm` becomes a controlled component with no state and no ref, the handle interface is gone, and `invoiceMath.ts` is unchanged.

```tsx file=InvoiceEditor.tsx
import { useState } from 'react';
import { type LineItem, formatCents, subtotalCents } from './invoiceMath';
import { LineItemsForm } from './LineItemsForm';

export interface DraftInvoice {
  number: string;
  currency: string;
  taxRatePercent: number;
  lines: LineItem[];
}

type Props = { invoice: DraftInvoice; onSave: (lines: LineItem[]) => Promise<void> };

export function InvoiceEditor({ invoice, onSave }: Props) {
  const [lines, setLines] = useState(invoice.lines);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const subtotal = subtotalCents(lines);
  const tax = Math.round((subtotal * invoice.taxRatePercent) / 100);
  const money = (cents: number) => formatCents(cents, invoice.currency);

  const setQuantity = (id: string, quantity: number) =>
    setLines((current) => current.map((line) => (line.id === id ? { ...line, quantity } : line)));

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await onSave(lines.filter((line) => line.quantity > 0));
    } catch {
      setError('The draft could not be saved. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label={`Invoice ${invoice.number}`}>
      <LineItemsForm lines={lines} onQuantityChange={setQuantity} />
      <dl>
        <dt>Subtotal</dt>
        <dd>{money(subtotal)}</dd>
        <dt>Tax ({invoice.taxRatePercent}%)</dt>
        <dd>{money(tax)}</dd>
        <dt>Total</dt>
        <dd>{money(subtotal + tax)}</dd>
      </dl>
      {error && <p role="alert">{error}</p>}
      <button type="button" onClick={() => setLines(invoice.lines)}>
        Discard changes
      </button>
      <button type="button" onClick={save} disabled={saving}>
        {saving ? 'Saving…' : 'Save draft'}
      </button>
    </section>
  );
}
```

```tsx file=LineItemsForm.tsx
import type { LineItem } from './invoiceMath';

type Props = { lines: LineItem[]; onQuantityChange: (id: string, quantity: number) => void };

export function LineItemsForm({ lines, onQuantityChange }: Props) {
  return (
    <fieldset>
      <legend>Line items</legend>
      {lines.map((line) => (
        <label key={line.id}>
          {line.description}
          <input
            type="number"
            min={0}
            value={line.quantity}
            onChange={(event) =>
              onQuantityChange(line.id, Math.max(0, Math.trunc(event.target.valueAsNumber) || 0))
            }
          />
        </label>
      ))}
    </fieldset>
  );
}
```

```typescript file=invoiceMath.ts
export interface LineItem {
  id: string;
  description: string;
  quantity: number;
  unitPriceCents: number;
}

export function subtotalCents(lines: LineItem[]): number {
  return lines.reduce((sum, line) => sum + line.quantity * line.unitPriceCents, 0);
}

export function formatCents(cents: number, currency: string): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
}
```

The form is now trivial to reuse and to test with plain props, and the next feature touches the editor's state and one prop, not a protocol between two files.

### Takeaways
- An imperative handle that gets or sets a child's state means the state lives in the wrong component. Handles are for things props cannot express, such as focus or scrolling.
- A child that reports a derived value to its parent from an effect is a sign the parent needs the data itself.
- Put state in the closest component that reads or writes it, then pass values down and changes up.
- Count the channels between two modules. Three ways of moving one piece of data is a boundary in the wrong place.

### Go deeper
- React docs, "Sharing State Between Components".
- React docs, "You Might Not Need an Effect", the section "Notifying parent components about state changes".
- Martin Fowler, *Refactoring* (2nd ed.), chapter 3, "Insider Trading".
