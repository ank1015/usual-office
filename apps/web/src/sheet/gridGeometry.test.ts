import { expect, test } from 'vitest';

import { GridAxis } from './gridGeometry.ts';

test('a sparse axis finds mixed-size rows and boundaries far from its origin', () => {
  const axis = new GridAxis(1_048_576, 21, [
    [1, 200],
    [999_999, 2],
  ]);
  const lastOverride = 999_999 * 21 + 179;
  expect(axis.offset(999_999)).toBe(lastOverride);
  expect(axis.at(lastOverride - 1)).toBe(999_998);
  expect(axis.at(lastOverride + 1)).toBe(999_999);
  expect(axis.at(lastOverride + 2)).toBe(1_000_000);
  expect(axis.window(lastOverride, 2).map(({ index }) => index)).toEqual([
    999_991, 999_992, 999_993, 999_994, 999_995, 999_996, 999_997, 999_998, 999_999, 1_000_000,
    1_000_001,
  ]);
  expect(axis.total).toBe(1_048_576 * 21 + 179 - 19);
});

test('paging counts only fully visible rows, and reveal prioritizes the leading edge of a tall row', () => {
  const axis = new GridAxis(5, 21, [[2, 2000]]);
  expect(axis.wholeRows(1, 41)).toEqual({ first: 1, count: 1 });
  expect(axis.wholeRows(50, 300).count).toBe(0);
  expect(axis.reveal(2, 50, 300)).toBe(42);
  expect(axis.reveal(2, 30, 300)).toBe(30);
  expect(axis.reveal(1, 0, 30)).toBe(12);
  expect(axis.reveal(1, 12, 30)).toBe(12);
});
