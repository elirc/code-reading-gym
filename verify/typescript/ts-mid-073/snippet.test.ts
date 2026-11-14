// Bug harness for a diff exercise. The PR set out to change no behavior, so base.ts (the version
// before the PR, extracted beside original.ts) is the reference: the version under test must read
// every sheet exactly as base.ts does. The first block fails on the PR's version; the second pins
// behavior the radix mix-up does not reach (0s, blank cells, the header check), so it passes on both.
import { describe, expect, it } from 'vitest';
import { loadTarget } from '../../_lib/target';
import * as base from './base';

const { parseSizeRuns, SizeRunFormatError } = await loadTarget<typeof import('./original')>(import.meta.url);

const HEADER = 'sku,XS,S,M,L,XL';
const sheet = (...rows: string[]) => [HEADER, ...rows].join('\n');
const sizes = (XS: number, S: number, M: number, L: number, XL: number) => ({ XS, S, M, L, XL });

describe('quantities are read as decimal numbers in every size column', () => {
  it('reads a typical size run', () => {
    expect(parseSizeRuns(sheet('TEE-NAVY,4,12,18,9,3'))).toEqual([
      { sku: 'TEE-NAVY', quantities: sizes(4, 12, 18, 9, 3) },
    ]);
  });

  it('reads the same cell value the same way whatever its column', () => {
    expect(parseSizeRuns(sheet('HOOD-GRY,10,10,10,10,10'))[0]?.quantities).toEqual(sizes(10, 10, 10, 10, 10));
    expect(parseSizeRuns(sheet('CAP-RED,7,7,7,7,7'))[0]?.quantities).toEqual(sizes(7, 7, 7, 7, 7));
  });

  it('parses every sheet in a grid exactly as the pre-PR version does', () => {
    // A fractional typo ("2.5") and padded cells are read as the old loop read them: truncated, trimmed.
    const values = ['0', '1', '2', '3', '7', '9', '10', '12', '25', '100', '', ' 4', '2.5'];
    const rows: string[] = [];
    for (let r = 0; r < 40; r++) {
      const cells = Array.from({ length: 5 }, (_, c) => values[(r * 7 + c * 3) % values.length]);
      rows.push([`SKU-${r}`, ...cells].join(','));
    }
    const csv = sheet(...rows);
    const expected = base.parseSizeRuns(csv);
    expect(expected).toHaveLength(40);
    expect(parseSizeRuns(csv)).toEqual(expected);
  });
});

describe('behavior the change does not touch', () => {
  it('reads zeros in every column', () => {
    expect(parseSizeRuns(sheet('SOCK-BLK,0,0,0,0,0'))[0]?.quantities).toEqual(sizes(0, 0, 0, 0, 0));
  });

  it('treats blank and missing cells as 0', () => {
    expect(parseSizeRuns(sheet('BELT-TAN,6,,,,', 'SCARF-OAT,3'))).toEqual([
      { sku: 'BELT-TAN', quantities: sizes(6, 0, 0, 0, 0) },
      { sku: 'SCARF-OAT', quantities: sizes(3, 0, 0, 0, 0) },
    ]);
  });

  it('skips blank lines, trims the sku and accepts Windows line endings', () => {
    const csv = ['sku, XS, S, M, L, XL', '  POLO-WHT ,2', '', '   ', 'POLO-BLK,0'].join('\r\n');
    expect(parseSizeRuns(`${csv}\r\n`)).toEqual([
      { sku: 'POLO-WHT', quantities: sizes(2, 0, 0, 0, 0) },
      { sku: 'POLO-BLK', quantities: sizes(0, 0, 0, 0, 0) },
    ]);
  });

  it('rejects a sheet whose columns are not the expected sizes', () => {
    const read = () => parseSizeRuns('sku,S,M,L,XL,XS\nTEE-NAVY,1,2,3,4,5');
    expect(read).toThrow(SizeRunFormatError);
    expect(read).toThrow('expected the header "sku,XS,S,M,L,XL", got "sku,S,M,L,XL,XS"');
  });

  it('returns no rows for a sheet with only a header', () => {
    expect(parseSizeRuns(`${HEADER}\n`)).toEqual([]);
  });
});
