// Bug harness: one tap on +2 must add two to the count, exactly like two taps on +1. On the
// original both `increment()` calls in `addPair` compute from the same render's `qty`, so the
// +2 tests fail by assertion. The single steps, the clamps, the variance and saving pass on both.
// Counts are read with vitest matchers on textContent, so a failure is a plain AssertionError.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { loadTarget } from '../../_lib/target';

const { CycleCountRow } = await loadTarget<typeof import('./original')>(import.meta.url);

function renderRow(onHand = 4, binCapacity = 12) {
  const onSave = vi.fn();
  render(
    <CycleCountRow
      sku="SKU-7731"
      label="Ear tips, twin pack"
      onHand={onHand}
      binCapacity={binCapacity}
      onSave={onSave}
    />,
  );
  return { onSave, user: userEvent.setup() };
}

const counted = () => screen.getByLabelText('Counted').textContent;
const variance = () => screen.getByText(/vs system/).textContent;
const button = (name: string) => screen.getByRole('button', { name });

describe('+2 adds a twin pack', () => {
  it('adds two with one tap', async () => {
    const { user } = renderRow(4);
    await user.click(button('Add two'));
    expect(counted()).toBe('6');
    expect(variance()).toBe('+2 vs system');
  });

  it('adds four with two taps', async () => {
    const { user } = renderRow(4);
    await user.click(button('Add two'));
    await user.click(button('Add two'));
    expect(counted()).toBe('8');
  });

  it('matches two taps on +1, and saves the full count', async () => {
    const { user, onSave } = renderRow(0);
    await user.click(button('Add one'));
    await user.click(button('Add one'));
    expect(counted()).toBe('2');
    await user.click(button('Add two'));
    expect(counted()).toBe('4');
    await user.click(button('Save count'));
    expect(onSave.mock.calls).toEqual([['SKU-7731', 4]]);
  });

  it('can fill the bin exactly', async () => {
    const { user } = renderRow(8, 10);
    await user.click(button('Add two'));
    expect(counted()).toBe('10');
    expect((button('Add two') as HTMLButtonElement).disabled).toBe(true);
    expect((button('Add one') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('behavior the defect does not touch', () => {
  it('starts at the on-hand figure and matches the system', () => {
    renderRow(4);
    expect(counted()).toBe('4');
    expect(variance()).toBe('0 vs system');
    expect(screen.getByRole('group', { name: 'Count for Ear tips, twin pack' })).toBeTruthy();
  });

  it('steps by one in each direction and shows the variance with its sign', async () => {
    const { user } = renderRow(4);
    await user.click(button('Add one'));
    expect(counted()).toBe('5');
    expect(variance()).toBe('+1 vs system');
    await user.click(button('Remove one'));
    await user.click(button('Remove one'));
    await user.click(button('Remove one'));
    expect(counted()).toBe('2');
    expect(variance()).toBe('-2 vs system');
  });

  it('stops at zero and at the bin capacity', async () => {
    const { user } = renderRow(1, 2);
    await user.click(button('Remove one'));
    expect(counted()).toBe('0');
    expect((button('Remove one') as HTMLButtonElement).disabled).toBe(true);
    await user.click(button('Remove one'));
    expect(counted()).toBe('0');
    await user.click(button('Add one'));
    await user.click(button('Add one'));
    await user.click(button('Add one'));
    expect(counted()).toBe('2');
  });

  it('disables +2 when it would pass the bin capacity', () => {
    renderRow(9, 10);
    expect((button('Add two') as HTMLButtonElement).disabled).toBe(true);
    expect((button('Add one') as HTMLButtonElement).disabled).toBe(false);
  });

  it('saves the count after single steps', async () => {
    const { user, onSave } = renderRow(4);
    await user.click(button('Remove one'));
    await user.click(button('Save count'));
    expect(onSave.mock.calls).toEqual([['SKU-7731', 3]]);
  });
});
