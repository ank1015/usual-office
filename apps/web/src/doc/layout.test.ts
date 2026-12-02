import { describe, expect, test } from 'vitest';

import { paginate, sameLayout } from './layout.ts';

// A page's text 100 pixels high, the next page's 120 pixels on.
const HEIGHT = 100;
const STRIDE = 120;

const lines = (count: number, height = 20) => Array.from({ length: count }, () => height);

describe('[DOCS-PAGE-002] text runs on to the next page', () => {
  test('what fits stays on one page', () => {
    const layout = paginate(
      [
        { id: 'a', before: 0, after: 10, lines: lines(2) },
        { id: 'b', before: 0, after: 0, lines: lines(2) },
      ],
      HEIGHT,
      STRIDE,
    );
    expect(layout.pages).toBe(1);
    expect(layout.pieces.get('b')).toEqual([{ line: 0, margin: 0, page: 0 }]);
  });

  test('a paragraph goes on from the line that does not fit, at the next page text top', () => {
    const layout = paginate([{ id: 'a', before: 0, after: 0, lines: lines(7) }], HEIGHT, STRIDE);
    // Five lines fill the first page (100 pixels); the sixth starts the second, at 120.
    expect(layout.pieces.get('a')).toEqual([
      { line: 0, margin: 0, page: 0 },
      { line: 5, margin: 20, page: 1 },
    ]);
    expect(layout.pages).toBe(2);
  });

  test('a paragraph whose first line does not fit goes to the next page whole', () => {
    const layout = paginate(
      [
        { id: 'a', before: 0, after: 15, lines: lines(4) },
        { id: 'b', before: 6, after: 0, lines: lines(2) },
      ],
      HEIGHT,
      STRIDE,
    );
    // `a` ends at 95: `b`'s first line, after its space before, would end at 121.
    expect(layout.pieces.get('b')).toEqual([{ line: 0, margin: 25, page: 1 }]);
  });

  test('a line taller than a page stays on its page, and pages are added as text grows', () => {
    const layout = paginate(
      [{ id: 'a', before: 0, after: 0, lines: [150, 20, ...lines(12)] }],
      HEIGHT,
      STRIDE,
    );
    expect(layout.pieces.get('a')?.map((p) => [p.line, p.page])).toEqual([
      [0, 0],
      [1, 1],
      [6, 2],
      [11, 3],
    ]);
    expect(layout.pages).toBe(4);
    expect(
      paginate([{ id: 'a', before: 0, after: 0, lines: lines(1) }], HEIGHT, STRIDE).pages,
    ).toBe(1);
  });

  test('layouts a rounding apart are the same', () => {
    const a = paginate([{ id: 'a', before: 0, after: 0, lines: lines(7) }], HEIGHT, STRIDE);
    const b = paginate([{ id: 'a', before: 0, after: 0, lines: lines(7, 20.01) }], HEIGHT, STRIDE);
    expect(sameLayout(a, b)).toBe(true);
    const c = paginate([{ id: 'a', before: 0, after: 0, lines: lines(8, 15) }], HEIGHT, STRIDE);
    expect(sameLayout(a, c)).toBe(false);
  });
});

test('[DOCS-LAYOUT-001] explicit breaks end a page even if its next paragraph would fit', () => {
  const layout = paginate(
    [
      { id: 'a', before: 0, after: 0, lines: lines(1), pageBreakBefore: true },
      { id: 'b', before: 0, after: 0, lines: lines(4), pageBreakBefore: true },
      { id: 'c', before: 0, after: 0, lines: lines(2), pageBreakBefore: true },
    ],
    HEIGHT,
    STRIDE,
  );
  expect(layout.pieces.get('a')).toEqual([{ line: 0, margin: 0, page: 0 }]);
  expect(layout.pieces.get('b')).toEqual([{ line: 0, margin: 100, page: 1 }]);
  // The last paragraph would overflow. The manual and automatic breaks count as one.
  expect(layout.pieces.get('c')).toEqual([{ line: 0, margin: 40, page: 2 }]);
  expect(layout.pages).toBe(3);
});
test('[DOCS-PAGE-101] a manual break starts a new page even when the paragraph fits', () => {
  const layout = paginate(
    [
      { id: 'a', before: 0, after: 5, lines: lines(1) },
      { id: 'b', before: 0, after: 0, lines: lines(1), pageBreakBefore: true },
      { id: 'c', before: 0, after: 0, lines: lines(1) },
    ],
    HEIGHT,
    STRIDE,
  );
  expect(layout.pages).toBe(2);
  expect(layout.pieces.get('b')).toEqual([{ line: 0, margin: 95, page: 1 }]);
  expect(layout.pieces.get('c')).toEqual([{ line: 0, margin: 0, page: 1 }]);
});
