// Types the snippet imports, plus an in-memory feed for the tests. `subscribe` registers a local
// listener and returns the function that removes it, as the dashboard's websocket wrapper does.
export interface Reading {
  deviceId: string;
  seq: number;
  value: number;
  unit: string;
}

export interface TelemetryFeed {
  subscribe(listener: (reading: Reading) => void): () => void;
}

export interface FakeFeed extends TelemetryFeed {
  emit(reading: Reading): void;
  listenerCount(): number;
  subscribeCalls: number;
}

export function createFakeFeed(): FakeFeed {
  const listeners = new Set<(reading: Reading) => void>();
  const feed: FakeFeed = {
    subscribeCalls: 0,
    subscribe(listener) {
      feed.subscribeCalls += 1;
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit(reading) {
      for (const listener of [...listeners]) listener(reading);
    },
    listenerCount: () => listeners.size,
  };
  return feed;
}
