/**
 * Clean trap: the effect never aborts its request and relies on a per-run `ignore` flag.
 * These tests settle the client's promises by hand, in the orders a real network produces, and
 * assert the edge cases the snippet appears to get wrong:
 *   - a late response for an older term never replaces (or flashes before) the current term's results;
 *   - a late failure for an older term never wipes the current results;
 *   - a response that lands after the box is cleared, or after unmount, is not applied at all.
 *
 * "Not applied" is checked two ways. The DOM is the primary evidence. Because React 18 no longer
 * warns about updates on an unmounted component, the unmount case would be unobservable in the
 * DOM, so `useState` is wrapped to count calls to the state setter the snippet makes.
 *
 * Limits of that counter: it only sees the named `useState` import. State held through
 * `React.useState` (default export) or `useReducer` is invisible to it, so for a snippet written
 * that way the count assertions would pass vacuously. The first test is the positive control: it
 * fails if the counter does not move when a current response is applied.
 *
 * Correctness tests only look at the first argument of `searchPlaces`, so a variant that also
 * passes an AbortSignal satisfies them. Tests titled "characterization:" pin choices of this
 * snippet that another correct design could make differently.
 */
import { StrictMode } from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { loadTarget } from '../../_lib/target';
import { searchPlaces, type Place } from './placesClient';

const setterCalls = vi.hoisted(() => ({ count: 0 }));

vi.mock('./placesClient', () => ({ searchPlaces: vi.fn() }));

// Only modules that vitest transforms (the snippet and this file) see this wrapper; react-dom and
// Testing Library load the real `react` package.
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  const useState = <S,>(initial: S | (() => S)) => {
    const [value, setValue] = actual.useState(initial);
    const counted: typeof setValue = (next) => {
      setterCalls.count += 1;
      setValue(next);
    };
    return [value, counted] as const;
  };
  return { ...actual, useState };
});

const { PlaceSuggestions } = await loadTarget<typeof import('./original')>(import.meta.url);

interface PendingRequest {
  term: string;
  resolve: (places: Place[]) => void;
  reject: (reason: Error) => void;
}

let requests: PendingRequest[] = [];
let consoleError: ReturnType<typeof vi.spyOn>;

const place = (label: string): Place => ({ id: label.toLowerCase().replace(/\W+/g, '-'), label, lat: 0, lng: 0 });
const SPR = [place('Spruce Grove, AB'), place('Spring Hill, TN')];
const SPRI = [place('Springfield, IL'), place('Springdale, AR')];

/** The oldest unsettled request made for `term`. */
function requestFor(term: string): PendingRequest {
  const index = requests.findIndex((r) => r.term === term);
  if (index === -1) throw new Error(`no pending request for "${term}"; pending: ${requests.map((r) => r.term).join(', ')}`);
  const [request] = requests.splice(index, 1);
  return request!;
}

const respond = (term: string, places: Place[]) => act(async () => requestFor(term).resolve(places));
const fail = (term: string) => act(async () => requestFor(term).reject(new Error('503 from geocoder')));

const shownLabels = () => screen.queryAllByRole('button').map((b) => b.textContent);
const noop = () => {};
const requestedTerms = () => vi.mocked(searchPlaces).mock.calls.map((call) => call[0]);

beforeEach(() => {
  requests = [];
  setterCalls.count = 0;
  vi.mocked(searchPlaces).mockReset();
  vi.mocked(searchPlaces).mockImplementation(
    (term) => new Promise<Place[]>((resolve, reject) => requests.push({ term, resolve, reject })),
  );
  consoleError = vi.spyOn(console, 'error').mockImplementation(noop);
});

afterEach(() => {
  // No React warnings (act, unmounted updates, keys) and no stray errors in any scenario.
  expect(consoleError).not.toHaveBeenCalled();
  consoleError.mockRestore();
});

test('shows the suggestions for the query and reports the selected place', async () => {
  const onSelect = vi.fn();
  render(<PlaceSuggestions debouncedQuery="spri" onSelect={onSelect} />);
  expect(screen.queryByRole('list')).toBeNull();

  expect(setterCalls.count).toBe(0);
  await respond('spri', SPRI);
  expect(shownLabels()).toEqual(['Springfield, IL', 'Springdale, AR']);
  // Positive control for the setter counter used by the "not applied" assertions below.
  expect(setterCalls.count).toBeGreaterThan(0);

  act(() => screen.getByRole('button', { name: 'Springdale, AR' }).click());
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(SPRI[1]);
});

test('a slow response for the older query does not replace the newer results', async () => {
  const { rerender } = render(<PlaceSuggestions debouncedQuery="spr" onSelect={noop} />);
  rerender(<PlaceSuggestions debouncedQuery="spri" onSelect={noop} />);
  expect(requestedTerms()).toEqual(['spr', 'spri']);

  await respond('spri', SPRI);
  expect(shownLabels()).toEqual(['Springfield, IL', 'Springdale, AR']);

  const callsBeforeStale = setterCalls.count;
  await respond('spr', SPR);
  expect(shownLabels()).toEqual(['Springfield, IL', 'Springdale, AR']);
  expect(setterCalls.count).toBe(callsBeforeStale);
});

test('the older response arriving first is never shown, not even briefly', async () => {
  const { rerender } = render(<PlaceSuggestions debouncedQuery="spr" onSelect={noop} />);
  rerender(<PlaceSuggestions debouncedQuery="spri" onSelect={noop} />);

  await respond('spr', SPR);
  expect(screen.queryByRole('list')).toBeNull();
  expect(setterCalls.count).toBe(0);

  await respond('spri', SPRI);
  expect(shownLabels()).toEqual(['Springfield, IL', 'Springdale, AR']);
});

test('a late failure of the older query does not wipe the newer results', async () => {
  const { rerender } = render(<PlaceSuggestions debouncedQuery="spr" onSelect={noop} />);
  rerender(<PlaceSuggestions debouncedQuery="spri" onSelect={noop} />);

  await respond('spri', SPRI);
  await fail('spr');
  expect(shownLabels()).toEqual(['Springfield, IL', 'Springdale, AR']);
});

test('a failure of the current query clears the list', async () => {
  const { rerender } = render(<PlaceSuggestions debouncedQuery="spr" onSelect={noop} />);
  await respond('spr', SPR);
  rerender(<PlaceSuggestions debouncedQuery="spri" onSelect={noop} />);

  await fail('spri');
  expect(screen.queryByRole('list')).toBeNull();
});

test('a response that lands after the box is cleared is dropped, also once a new term is typed', async () => {
  const { rerender } = render(<PlaceSuggestions debouncedQuery="be" onSelect={noop} />);
  rerender(<PlaceSuggestions debouncedQuery="" onSelect={noop} />);
  expect(requestedTerms()).toEqual(['be']);

  await respond('be', [place('Bend, OR')]);
  expect(screen.queryByRole('list')).toBeNull();
  expect(setterCalls.count).toBe(0);

  // Hiding the list for a short term is not what protects it: the response was never stored.
  rerender(<PlaceSuggestions debouncedQuery="spri" onSelect={noop} />);
  expect(screen.queryByRole('list')).toBeNull();
  await respond('spri', SPRI);
  expect(shownLabels()).toEqual(['Springfield, IL', 'Springdale, AR']);
});

test('nothing is applied after unmount, on success or on failure', async () => {
  const first = render(<PlaceSuggestions debouncedQuery="spr" onSelect={noop} />);
  first.unmount();
  await respond('spr', SPR);

  const second = render(<PlaceSuggestions debouncedQuery="spri" onSelect={noop} />);
  second.unmount();
  await fail('spri');

  expect(setterCalls.count).toBe(0);
  expect(document.body.querySelector('ul')).toBeNull();
});

test('queries shorter than two characters make no request and hide the list', async () => {
  const { rerender } = render(<PlaceSuggestions debouncedQuery=" s " onSelect={noop} />);
  expect(vi.mocked(searchPlaces)).not.toHaveBeenCalled();

  rerender(<PlaceSuggestions debouncedQuery="spr" onSelect={noop} />);
  await respond('spr', SPR);
  expect(shownLabels()).toHaveLength(2);

  rerender(<PlaceSuggestions debouncedQuery="s" onSelect={noop} />);
  expect(screen.queryByRole('list')).toBeNull();
  expect(vi.mocked(searchPlaces)).toHaveBeenCalledTimes(1);
});

test('a trailing space neither refetches nor invalidates the request in flight', async () => {
  const { rerender } = render(<PlaceSuggestions debouncedQuery="spr" onSelect={noop} />);
  rerender(<PlaceSuggestions debouncedQuery="spr " onSelect={noop} />);
  expect(vi.mocked(searchPlaces)).toHaveBeenCalledTimes(1);

  await respond('spr', SPR);
  expect(shownLabels()).toEqual(['Spruce Grove, AB', 'Spring Hill, TN']);
});

test('under StrictMode only the second, surviving effect run applies its response', async () => {
  render(
    <StrictMode>
      <PlaceSuggestions debouncedQuery="spr" onSelect={noop} />
    </StrictMode>,
  );
  // Development StrictMode runs effect, cleanup, effect: two requests for the same term.
  expect(requestedTerms()).toEqual(['spr', 'spr']);

  await respond('spr', [place('From the discarded run')]);
  expect(screen.queryByRole('list')).toBeNull();

  await respond('spr', SPR);
  expect(shownLabels()).toEqual(['Spruce Grove, AB', 'Spring Hill, TN']);
});

test('characterization: the previous suggestions stay visible while the next term loads', async () => {
  const { rerender } = render(<PlaceSuggestions debouncedQuery="spr" onSelect={noop} />);
  await respond('spr', SPR);

  rerender(<PlaceSuggestions debouncedQuery="spri" onSelect={noop} />);
  expect(shownLabels()).toEqual(['Spruce Grove, AB', 'Spring Hill, TN']);

  await respond('spri', []);
  expect(screen.queryByRole('list')).toBeNull();
});
