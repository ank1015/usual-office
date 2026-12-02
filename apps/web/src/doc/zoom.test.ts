import { expect, test } from 'vitest';

import { clampZoom, stepZoom } from './zoom.ts';

test('Zoom In and Zoom Out go 10% at a time', () => {
  expect(stepZoom(100, 1)).toBe(110);
  expect(stepZoom(100, -1)).toBe(90);
  expect(stepZoom(250, 1)).toBe(260);
});

test('the zoom stays from 50% to 500%', () => {
  expect(stepZoom(50, -1)).toBe(50);
  expect(stepZoom(500, 1)).toBe(500);
  expect(stepZoom(490, 1)).toBe(500);
  expect(stepZoom(60, -1)).toBe(50);
});

test('a zoom between two steps goes to the next step, not past it', () => {
  expect(stepZoom(105, 1)).toBe(110);
  expect(stepZoom(105, -1)).toBe(100);
});

test('a zoom from the slider is put on a step, within the range', () => {
  expect(clampZoom(123)).toBe(120);
  expect(clampZoom(126)).toBe(130);
  expect(clampZoom(10)).toBe(50);
  expect(clampZoom(900)).toBe(500);
});
