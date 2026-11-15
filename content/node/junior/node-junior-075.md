---
id: node-junior-075
title: Response cache snapshot on restart
headline: "`JSON.stringify` writes a Map as `{}`, so every snapshot is saved empty"
lang: node
level: junior
kind: bug
topic: logic
tags: [json-stringify-map, silent-data-loss, cache-warm-start, serialization]
smells: []
refactorings: []
bug_class: library-contract-misuse
domain: caching
context: An API gateway keeps upstream responses in an in-memory `Map` keyed by request URL. On shutdown it calls `dumpCache` and logs how many entries were saved; on start it calls `warmCache` with the same file. A coding assistant drafted both functions from a one-line request.
est_minutes: 4
path: ai-generated-code
notice_first: L10-12
---

## Code

```javascript
import { readFile, rename, writeFile } from 'node:fs/promises';

const SNAPSHOT_VERSION = 1;

export async function dumpCache(cache, path, now = Date.now()) {
  const live = new Map();
  for (const [key, entry] of cache) {
    if (entry.expiresAt > now) live.set(key, entry);
  }
  const snapshot = { version: SNAPSHOT_VERSION, savedAt: now, entries: live };
  const tmpPath = `${path}.tmp`;
  await writeFile(tmpPath, JSON.stringify(snapshot));
  await rename(tmpPath, path);
  return live.size;
}

export async function warmCache(cache, path, now = Date.now()) {
  let snapshot;
  try {
    snapshot = JSON.parse(await readFile(path, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return 0;
    throw err;
  }
  if (snapshot.version !== SNAPSHOT_VERSION) return 0;

  let restored = 0;
  for (const [key, entry] of Object.entries(snapshot.entries)) {
    if (entry.expiresAt > now) {
      cache.set(key, entry);
      restored += 1;
    }
  }
  return restored;
}
```

## Review

- L10-12 | bug | `JSON.stringify` serialises only an object's own enumerable properties, and a `Map` keeps its entries elsewhere, so `entries` is written as `{}` whatever the cache holds. Every snapshot is empty and every restart starts cold. Convert first: `entries: Object.fromEntries(live)`, which is the shape `warmCache` already reads.
- L14 | design | The count comes from `live`, not from what reached the file, so the shutdown log reports hundreds of entries saved while the file holds none. That is why the empty snapshots went unnoticed. A round-trip test (dump, warm into a new `Map`, compare) would have failed at once.
- L11-13 | praise | Writing to a temporary file and renaming it means a crash halfway through the write leaves the previous snapshot in place instead of half a JSON document.
- L21-23 | praise | Only a missing file means "no snapshot"; any other read or parse error is rethrown, so a corrupt or unreadable snapshot is reported instead of being treated as a cold start.
- L25 | praise | The version check means a format change is a deliberate cold start rather than a crash on the first restart after a deploy.

## Write-up

### What to notice
Code that serialises data should be read as a round trip: what goes into the file, and what does the reader expect to find there? `warmCache` reads `snapshot.entries` with `Object.entries`, so it expects a plain object keyed by URL. `dumpCache` puts a `Map` in that place.

`JSON.stringify` knows nothing about `Map` or `Set`. It writes an object's own enumerable properties, and a `Map` has none: its entries live in an internal slot. So `JSON.stringify(new Map([['a', 1]]))` is `"{}"`. Nothing throws, nothing warns, and the file is valid JSON in the right shape.

Then look at what the function reports. Line 14 returns `live.size`, the number of entries it meant to save. The log says "812 entries saved" while the file holds none.

### Why it matters
The snapshot exists to avoid a cold start: after a deploy the gateway would otherwise send every request upstream at once. With empty snapshots every restart is a cold start, and the only symptom is a burst of upstream load and slow responses after each deploy, which is easy to blame on the deploy itself. The log line points the other way.

Generated code is especially prone to this. Storing entries in a `Map` and calling `JSON.stringify` are both idiomatic on their own, and the two halves agree in shape, so the code reads as finished.

### Fixed version
Line 10 converts the `Map` to a plain object, the shape `warmCache` reads.

```javascript
import { readFile, rename, writeFile } from 'node:fs/promises';

const SNAPSHOT_VERSION = 1;

export async function dumpCache(cache, path, now = Date.now()) {
  const live = new Map();
  for (const [key, entry] of cache) {
    if (entry.expiresAt > now) live.set(key, entry);
  }
  const snapshot = { version: SNAPSHOT_VERSION, savedAt: now, entries: Object.fromEntries(live) };
  const tmpPath = `${path}.tmp`;
  await writeFile(tmpPath, JSON.stringify(snapshot));
  await rename(tmpPath, path);
  return live.size;
}

export async function warmCache(cache, path, now = Date.now()) {
  let snapshot;
  try {
    snapshot = JSON.parse(await readFile(path, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return 0;
    throw err;
  }
  if (snapshot.version !== SNAPSHOT_VERSION) return 0;

  let restored = 0;
  for (const [key, entry] of Object.entries(snapshot.entries)) {
    if (entry.expiresAt > now) {
      cache.set(key, entry);
      restored += 1;
    }
  }
  return restored;
}
```

`Object.fromEntries` turns keys into strings, which suits URL keys. A cache keyed by objects or numbers would store `[...live]` instead and read the pairs back with `for (const [key, entry] of snapshot.entries)`.

### Takeaways
- `JSON.stringify` writes a `Map` or `Set` as `{}` without complaint: convert it with `Object.fromEntries` or spread it into an array first.
- Test serialisation as a round trip: write, read back into a fresh object, and compare.
- A count reported by the writer proves nothing about the file; report what was actually written.

### Go deeper
- MDN Web Docs, "JSON.stringify()", the description of which values are serialised.
- MDN Web Docs, "Map", the section "Objects vs. Maps".
