import { expect, test } from 'vitest';

import { stepSize } from './TextTools.tsx';

test('font sizes step through Sheets’ list, to the next size in it from one between', () => {
  expect(stepSize(10, 1)).toBe(11);
  expect(stepSize(12, 1)).toBe(14);
  expect(stepSize(72, 1)).toBe(96);
  expect(stepSize(13, 1)).toBe(14);
  expect(stepSize(13, -1)).toBe(12);
  expect(stepSize(10.5, 1)).toBe(11);
  expect(stepSize(10.5, -1)).toBe(10);
  expect(stepSize(14, -1)).toBe(12);
});

test('past the list, sizes step by 24 up to 400, and below it by 1 down to 1', () => {
  expect(stepSize(96, 1)).toBe(120);
  expect(stepSize(100, 1)).toBe(120);
  expect(stepSize(120, -1)).toBe(96);
  expect(stepSize(100, -1)).toBe(96);
  expect(stepSize(390, 1)).toBe(400);
  expect(stepSize(400, 1)).toBe(400);
  expect(stepSize(400, -1)).toBe(384);
  expect(stepSize(6, -1)).toBe(5);
  expect(stepSize(5, 1)).toBe(6);
  expect(stepSize(5.5, 1)).toBe(6);
  expect(stepSize(1, -1)).toBe(1);
});
