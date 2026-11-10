// Supported pattern for "unhandled promise rejection" slots (docs/authoring.md).
//
//   import { captureUnhandled } from '../../_lib/unhandled';
//
//   it('reports the failed write instead of dropping it', async () => {
//     const { result, rejections } = await captureUnhandled(() => mod.saveAll(failingStore, items));
//     expect(rejections).toEqual([]);              // nothing escaped as an unhandled rejection
//     expect(result).toEqual({ saved: 2, failed: 1 }); // and the outcome is observable
//   });
//
// While `fn` runs, vitest's own unhandledRejection listeners are parked, so a rejection the snippet
// drops is handed to the test as data instead of failing the whole run with "Unhandled Rejection"
// (which the runner cannot attribute to a test). Always assert on the outcome as well: under the
// runner's sabotage pass nothing rejects, so `rejections` alone proves nothing.
type Listener = (...args: unknown[]) => void;

export interface Captured<T> {
  result: T | undefined;
  /** Error thrown or rejected by `fn` itself (a handled failure), if any. */
  error: unknown;
  /** Reasons of promises that rejected with nobody listening while `fn` ran. */
  rejections: unknown[];
}

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

export async function captureUnhandled<T>(fn: () => T | Promise<T>, settleTurns = 3): Promise<Captured<T>> {
  const parked = process.listeners('unhandledRejection') as Listener[];
  process.removeAllListeners('unhandledRejection');
  const rejections: unknown[] = [];
  const collect: Listener = (reason) => { rejections.push(reason); };
  process.on('unhandledRejection', collect);
  let result: T | undefined;
  let error: unknown;
  try {
    result = await fn();
  } catch (e) {
    error = e;
  }
  try {
    // Node reports unhandled rejections after the microtask queue drains; give it a few turns.
    for (let i = 0; i < settleTurns; i++) await turn();
  } finally {
    process.removeListener('unhandledRejection', collect);
    for (const l of parked) process.on('unhandledRejection', l);
  }
  return { result, error, rejections };
}
