# ts-mid-073 notes

- **Brief deviation.** The brief says `"10"` in the third column parses as 3 and later columns as NaN.
  With `map(parseInt)` the radix is the index in the mapped array, so the actual results are: index 0
  is parsed in base 10 (radix 0 means "pick for me"), index 1 in base 1, which is always NaN, index 2 in
  base 2 (`"10"` is 2), index 3 in base 3 (`"10"` is 3), index 4 in base 4. Here the sku is split off
  first, so the size columns are indexes 0 to 4. The snippet and write-up state the real behavior.
- **NaN is invisible.** The PR keeps the old "blank cell is 0" rule as `counts[i] || 0`, which also
  turns every NaN into 0. The bug therefore never throws; it returns plausible wrong quantities.
- **Reference implementation.** The harness compares the version under test with `base.ts`, the
  pre-PR version that extraction writes beside `original.ts`. The PR claimed no behavior change, so
  base is the specification. The grid includes `"2.5"` and padded cells, so wrong fixes that switch
  to `Number` or `parseFloat` fail as well as `Number.parseInt` (the same function as `parseInt`).
- `parseInt(cell)` without a radix would pass every test here; it differs from base only for `0x`
  prefixes, which a size-run sheet does not contain. The fixed version names radix 10, as base did.
