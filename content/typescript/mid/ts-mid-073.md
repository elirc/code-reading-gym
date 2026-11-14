---
id: ts-mid-073
title: Size-run sheet importer
headline: "`map(parseInt)` hands each cell its column index as the radix"
lang: typescript
level: mid
kind: bug
topic: logic
tags: [parseint-radix, callback-arity, silent-fallback, csv-import]
smells: []
refactorings: []
bug_class: library-contract-misuse
domain: file-import-export
context: Buyers export a size-run sheet from their planning spreadsheet and upload it here. The parsed quantities become the size breakdown on purchase orders sent to suppliers.
est_minutes: 5
format: diff
pr_description: "Tidy parseSizeRuns: destructure the header and rows, and replace the index loop and the mutable accumulator with filter, map and Object.fromEntries. Suggested by the editor's refactoring assistant. No behavior change intended."
path: ai-generated-code
notice_first: L22-24
---

## Code

```typescript base
export const SIZES = ['XS', 'S', 'M', 'L', 'XL'] as const;
export type Size = (typeof SIZES)[number];

export interface SizeRun {
  sku: string;
  quantities: Record<Size, number>;
}

export class SizeRunFormatError extends Error {}

const EXPECTED_HEADER = ['sku', ...SIZES].join(',');

/** Rows of the size-run sheet that buyers export. A blank or missing cell is a quantity of 0. */
export function parseSizeRuns(csv: string): SizeRun[] {
  const lines = csv.trim().split(/\r?\n/);
  const header = lines[0].replace(/\s/g, '');
  if (header !== EXPECTED_HEADER) {
    throw new SizeRunFormatError(`expected the header "${EXPECTED_HEADER}", got "${lines[0]}"`);
  }
  const runs: SizeRun[] = [];
  for (const line of lines.slice(1)) {
    if (line.trim() === '') continue;
    const cells = line.split(',');
    const quantities = {} as Record<Size, number>;
    for (let i = 0; i < SIZES.length; i++) {
      const count = parseInt(cells[i + 1] ?? '', 10);
      quantities[SIZES[i]] = Number.isNaN(count) ? 0 : count;
    }
    runs.push({ sku: cells[0].trim(), quantities });
  }
  return runs;
}
```

```typescript
export const SIZES = ['XS', 'S', 'M', 'L', 'XL'] as const;
export type Size = (typeof SIZES)[number];

export interface SizeRun {
  sku: string;
  quantities: Record<Size, number>;
}

export class SizeRunFormatError extends Error {}

const EXPECTED_HEADER = ['sku', ...SIZES].join(',');

/** Rows of the size-run sheet that buyers export. A blank or missing cell is a quantity of 0. */
export function parseSizeRuns(csv: string): SizeRun[] {
  const [header, ...rows] = csv.trim().split(/\r?\n/);
  if (header.replace(/\s/g, '') !== EXPECTED_HEADER) {
    throw new SizeRunFormatError(`expected the header "${EXPECTED_HEADER}", got "${header}"`);
  }
  return rows
    .filter((row) => row.trim() !== '')
    .map((row) => {
      const [sku, ...cells] = row.split(',');
      const counts = cells.map(parseInt);
      const quantities = Object.fromEntries(SIZES.map((size, i) => [size, counts[i] || 0]));
      return { sku: sku.trim(), quantities: quantities as Record<Size, number> };
    });
}
```

## Review

- L23 | bug | `map` calls its callback with `(cell, index, cells)`, and `parseInt` reads its second argument as the radix. Each size is parsed in the base of its column index: S in base 1, which is always `NaN`, M in base 2, L in base 3. The loop this replaces passed 10 explicitly; keep that with `cells.map((cell) => parseInt(cell, 10))`.
- L24 | design | `|| 0` was written for blank cells, but it also turns every `NaN` from line 23 into a believable 0, so a cell that fails to parse leaves no trace. The old loop had the same rule. As a follow-up, reject a non-blank cell that is not a whole number and name the row, so a malformed sheet fails at upload instead of on the purchase order.
- L15-18 | praise | Checking the header against the exact `sku,XS,S,M,L,XL` order is what lets line 24 pair cells with sizes by position. A sheet with reordered columns is refused instead of being read into the wrong sizes.
- L25 | nit | The cast is there because `Object.fromEntries` types its result as `{ [k: string]: number }`. It is safe while `SIZES` drives the keys, but it is one more place where the compiler has stopped checking. Not blocking.
- L19-26 | question | Is there a test that puts a quantity above 1 in every size column? A sheet of zeros parses the same in every column, and so does a 1 everywhere but S, which is why this kind of change can pass a fixture suite.

## Write-up

### What to notice
A tidy-up PR that claims no behavior change is reviewed hunk by hunk with one question: is this still the same computation? Lines 15 to 20 swap index arithmetic for destructuring and a `filter`; they compute the same thing. Line 23 is where the old loop body went, and the old body called `parseInt(cells[i + 1] ?? '', 10)`. The new line hands `parseInt` itself to `map`.

Whenever a function is passed by name, compare its parameters with what the caller supplies. `map` supplies the element, the index and the array. `parseInt(string, radix)` takes the index as its radix. Radix 0 means "choose for me", which is 10 for plain digits, so XS comes out right. Radix 1 is invalid, so S is always `NaN`. From radix 2 on, `parseInt` reads digits until the first one the base does not allow, so `"18"` in the M column is 1 and `"9"` in L is `NaN`.

Then look at line 24, because it decides what a wrong parse looks like. `NaN || 0` is 0, so nothing throws and nothing is logged.

TypeScript accepts all of this. `parseInt` takes `(string, number?)`, which fits `map`'s `(value: string, index: number)` callback, so the types match even though the meaning does not.

### Why it matters
A buyer uploads `TEE-NAVY,4,12,18,9,3`. The import returns 4, 0, 1, 0 and 3, which is 8 shirts instead of 46, and every value is a plausible quantity. The purchase order goes to the supplier with the wrong size breakdown, and the first sign is a delivery with no small or large shirts and a single medium.

Testing does not catch it easily. A fixture of zeros parses the same in every column, as do small sheets that only fill XS. Assistant-written tidies tend to produce exactly this change, because `xs.map(fn)` is idiomatic in general and wrong only for this `fn`.

### Fixed version
One line changes: the callback passes the cell alone and names the radix, as the loop did. Everything else in the PR is a faithful rewrite and stays.

```typescript
export const SIZES = ['XS', 'S', 'M', 'L', 'XL'] as const;
export type Size = (typeof SIZES)[number];

export interface SizeRun {
  sku: string;
  quantities: Record<Size, number>;
}

export class SizeRunFormatError extends Error {}

const EXPECTED_HEADER = ['sku', ...SIZES].join(',');

/** Rows of the size-run sheet that buyers export. A blank or missing cell is a quantity of 0. */
export function parseSizeRuns(csv: string): SizeRun[] {
  const [header, ...rows] = csv.trim().split(/\r?\n/);
  if (header.replace(/\s/g, '') !== EXPECTED_HEADER) {
    throw new SizeRunFormatError(`expected the header "${EXPECTED_HEADER}", got "${header}"`);
  }
  return rows
    .filter((row) => row.trim() !== '')
    .map((row) => {
      const [sku, ...cells] = row.split(',');
      const counts = cells.map((cell) => parseInt(cell, 10));
      const quantities = Object.fromEntries(SIZES.map((size, i) => [size, counts[i] || 0]));
      return { sku: sku.trim(), quantities: quantities as Record<Size, number> };
    });
}
```

`Number` and `parseFloat` look like tidier choices, but they change results the old code defined: `"2.5"` would become 2.5 instead of 2.

### Takeaways
- Passing a function by name to `map`, `forEach` or `filter` also passes it the index and the array. Check what the function does with a second and third argument.
- Review a "no behavior change" PR against the code it replaces, line by line, not against what the new code seems to say.
- A fallback such as `|| 0` decides what a failure looks like. Ask what else it catches besides the case it was written for.
- Test parsers with values above 1 in every position. Zeros and ones hide radix and indexing mistakes.

### Go deeper
- MDN Web Docs, "Array.prototype.map()", the example "Using parseInt() with map()".
- MDN Web Docs, "parseInt()", on the `radix` parameter.
- TypeScript Handbook, "Type Compatibility", the section "Comparing two functions".
