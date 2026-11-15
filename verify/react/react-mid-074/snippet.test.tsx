// Characterization harness for a multi-file smell. The same user scripts (edit quantities, discard,
// save, a failed save, a save still in flight) run against the original InvoiceEditor and the
// version under test. After every step the harness records what a user and the caller can observe
// (totals, input values, the alert, the save button, every payload passed to onSave and whether
// the caller's invoice object was modified), and the target must match the original step for step.
// The pinned cases at the bottom state the expected values literally, so the run against the
// original itself is meaningful.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { loadFile, loadTarget } from '../../_lib/target';
import type { DraftInvoice } from './original';

type EditorModule = typeof import('./original');
type LineItem = DraftInvoice['lines'][number];

const target = await loadTarget<EditorModule>(import.meta.url);
const original = await loadTarget<EditorModule>(import.meta.url, 'original');
const math = await loadFile<typeof import('./original/invoiceMath')>(import.meta.url, 'invoiceMath.ts');

const OFFICE: DraftInvoice = {
  number: 'INV-2026-0187',
  currency: 'USD',
  taxRatePercent: 8.25,
  lines: [
    { id: 'l1', description: 'Desk lamp', quantity: 2, unitPriceCents: 3450 },
    { id: 'l2', description: 'Monitor arm', quantity: 1, unitPriceCents: 8900 },
    { id: 'l3', description: 'Cable tray', quantity: 4, unitPriceCents: 1225 },
  ],
};
const EURO: DraftInvoice = {
  number: 'INV-2026-0190',
  currency: 'EUR',
  taxRatePercent: 19,
  lines: [{ id: 'e1', description: 'Standing mat', quantity: 3, unitPriceCents: 1999 }],
};
const EMPTY: DraftInvoice = { number: 'INV-2026-0191', currency: 'USD', taxRatePercent: 5, lines: [] };

type Step =
  | { quantity: string; value: string }
  | { click: 'Discard changes' | 'Save draft' }
  | { saveOutcome: 'resolve' | 'reject' | 'hold' }
  | { settle: 'resolve' | 'reject' };

interface Observation {
  terms: string[];
  amounts: string[];
  quantities: [string, string][];
  alert: string | null;
  saveButton: [string, boolean];
  saved: LineItem[][];
  invoiceUntouched: boolean;
}

interface Held {
  resolve: () => void;
  reject: (e: Error) => void;
}

async function run(mod: EditorModule, invoice: DraftInvoice, steps: Step[]): Promise<Observation[]> {
  const given = structuredClone(invoice);
  const saved: LineItem[][] = [];
  let outcome: 'resolve' | 'reject' | 'hold' = 'resolve';
  const held: Held[] = [];
  const onSave = (lines: LineItem[]) => {
    saved.push(structuredClone(lines));
    if (outcome === 'resolve') return Promise.resolve();
    if (outcome === 'reject') return Promise.reject(new Error('409 from billing API'));
    return new Promise<void>((resolve, reject) => {
      held.push({ resolve, reject });
    });
  };
  render(<mod.InvoiceEditor invoice={given} onSave={onSave} />);

  const observe = (): Observation => {
    const region = screen.getByRole('region', { name: `Invoice ${invoice.number}` });
    const save = screen.getAllByRole('button').find((b) => /Sav/.test(b.textContent ?? '')) as
      | HTMLButtonElement
      | undefined;
    return {
      terms: Array.from(region.querySelectorAll('dt'), (dt) => dt.textContent ?? ''),
      amounts: Array.from(region.querySelectorAll('dd'), (dd) => dd.textContent ?? ''),
      quantities: Array.from(region.querySelectorAll('label'), (label): [string, string] => [
        label.textContent ?? '',
        label.querySelector('input')?.value ?? '(no input)',
      ]),
      alert: screen.queryByRole('alert')?.textContent ?? null,
      saveButton: [save?.textContent ?? '(none)', save?.disabled ?? false],
      saved: structuredClone(saved),
      invoiceUntouched: JSON.stringify(given) === JSON.stringify(invoice),
    };
  };

  const seen = [observe()];
  for (const step of steps) {
    if ('quantity' in step) {
      fireEvent.change(screen.getByLabelText(step.quantity), { target: { value: step.value } });
    } else if ('click' in step) {
      const button = screen.getByRole('button', { name: step.click });
      await act(async () => {
        fireEvent.click(button);
      });
    } else if ('saveOutcome' in step) {
      outcome = step.saveOutcome;
    } else {
      const pending = held.shift();
      await act(async () => {
        if (step.settle === 'resolve') pending?.resolve();
        else pending?.reject(new Error('timeout from billing API'));
      });
    }
    seen.push(observe());
  }
  cleanup();
  return seen;
}

const SCRIPTS: [string, DraftInvoice, Step[]][] = [
  ['nothing changed', OFFICE, []],
  [
    'edit quantities, then save',
    OFFICE,
    [
      { quantity: 'Desk lamp', value: '3' },
      { quantity: 'Cable tray', value: '0' },
      { quantity: 'Monitor arm', value: '2.7' },
      { click: 'Save draft' },
    ],
  ],
  [
    'invalid input clamps to whole, non-negative quantities',
    OFFICE,
    [
      { quantity: 'Desk lamp', value: '-4' },
      { quantity: 'Monitor arm', value: '' },
      { quantity: 'Cable tray', value: '12' },
      { click: 'Save draft' },
    ],
  ],
  [
    'discard restores the invoice as loaded',
    OFFICE,
    [
      { quantity: 'Desk lamp', value: '9' },
      { quantity: 'Monitor arm', value: '0' },
      { click: 'Discard changes' },
      { click: 'Save draft' },
      { quantity: 'Cable tray', value: '1' },
      { click: 'Discard changes' },
    ],
  ],
  [
    'a failed save shows an alert that the next save clears',
    EURO,
    [
      { saveOutcome: 'reject' },
      { quantity: 'Standing mat', value: '5' },
      { click: 'Save draft' },
      { saveOutcome: 'resolve' },
      { click: 'Save draft' },
    ],
  ],
  [
    'a save in flight disables the button until it settles',
    OFFICE,
    [
      { saveOutcome: 'hold' },
      { click: 'Save draft' },
      { quantity: 'Desk lamp', value: '1' },
      { settle: 'reject' },
      { click: 'Save draft' },
      { settle: 'resolve' },
    ],
  ],
  ['an invoice with no lines', EMPTY, [{ click: 'Save draft' }]],
];

describe('the version under test behaves like the original', () => {
  it.each(SCRIPTS)('%s', async (_name, invoice, steps) => {
    const want = await run(original, invoice, steps);
    const got = await run(target, invoice, steps);
    expect(want).toHaveLength(steps.length + 1);
    expect(got).toEqual(want);
  });
});

describe('pinned behavior', () => {
  it('shows subtotal, tax and total for the invoice as loaded', async () => {
    const [first] = await run(target, OFFICE, []);
    expect(first?.terms).toEqual(['Subtotal', 'Tax (8.25%)', 'Total']);
    expect(first?.amounts).toEqual(['$207.00', '$17.08', '$224.08']);
    expect(first?.quantities).toEqual([
      ['Desk lamp', '2'],
      ['Monitor arm', '1'],
      ['Cable tray', '4'],
    ]);
    expect(first?.saveButton).toEqual(['Save draft', false]);
  });

  it('recomputes the totals as quantities change and saves only lines with a quantity', async () => {
    const seen = await run(target, OFFICE, [
      { quantity: 'Desk lamp', value: '3' },
      { quantity: 'Cable tray', value: '0' },
      { click: 'Save draft' },
    ]);
    expect(seen[1]?.amounts).toEqual(['$241.50', '$19.92', '$261.42']);
    expect(seen[2]?.amounts).toEqual(['$192.50', '$15.88', '$208.38']);
    expect(seen[3]?.saved).toEqual([
      [
        { id: 'l1', description: 'Desk lamp', quantity: 3, unitPriceCents: 3450 },
        { id: 'l2', description: 'Monitor arm', quantity: 1, unitPriceCents: 8900 },
      ],
    ]);
    expect(seen.every((o) => o.invoiceUntouched)).toBe(true);
  });

  it('discard puts back the quantities the invoice was loaded with', async () => {
    const seen = await run(target, OFFICE, [
      { quantity: 'Desk lamp', value: '9' },
      { click: 'Discard changes' },
    ]);
    expect(seen[1]?.quantities[0]).toEqual(['Desk lamp', '9']);
    expect(seen[2]?.quantities[0]).toEqual(['Desk lamp', '2']);
    expect(seen[2]?.amounts).toEqual(['$207.00', '$17.08', '$224.08']);
  });

  it('reports a failed save and keeps the edits', async () => {
    const seen = await run(target, EURO, [
      { saveOutcome: 'reject' },
      { quantity: 'Standing mat', value: '5' },
      { click: 'Save draft' },
    ]);
    expect(seen[3]?.alert).toBe('The draft could not be saved. Try again.');
    expect(seen[3]?.quantities).toEqual([['Standing mat', '5']]);
    expect(seen[3]?.amounts).toEqual(['€99.95', '€18.99', '€118.94']);
  });

  it('disables the save button while a save is in flight', async () => {
    const seen = await run(target, OFFICE, [
      { saveOutcome: 'hold' },
      { click: 'Save draft' },
      { settle: 'resolve' },
    ]);
    expect(seen[2]?.saveButton).toEqual(['Saving…', true]);
    expect(seen[3]?.saveButton).toEqual(['Save draft', false]);
  });

  it('keeps money in whole cents', () => {
    expect(math.subtotalCents(OFFICE.lines)).toBe(20700);
    expect(math.subtotalCents([])).toBe(0);
    expect(math.formatCents(1708, 'USD')).toBe('$17.08');
  });
});
