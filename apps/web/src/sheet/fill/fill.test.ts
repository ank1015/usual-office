import { type Op, type Range, Workbook } from '@usual-office/core';
import { describe, expect, test } from 'vitest';

import { cellKey, type SheetView } from '../editor.tsx';
import { fillDownTarget, fillOps, fillTarget } from './fill.ts';

const BLACK = { style: 'solid', color: '#000000' } as const;

function range(startRow: number, startCol: number, endRow = startRow, endCol = startCol): Range {
  return { startRow, startCol, endRow, endCol };
}

function viewOf(workbook: Workbook, sheet: string): SheetView {
  return {
    layout: workbook.layout(sheet),
    cells: workbook.cells(sheet),
    formats: new Map(workbook.formats(sheet).map((f) => [cellKey(f.row, f.col), f.format])),
    borders: workbook.borders(sheet),
    merges: workbook.merges(sheet),
  };
}

/** A workbook made by `setup`, then filled from `source` to `target`. */
function filled(setup: (sheet: string) => Op[], source: Range, target: Range, toggle = false) {
  const workbook = Workbook.create();
  const sheet = workbook.sheets()[0]?.id ?? '';
  for (const op of setup(sheet)) workbook.apply(op);
  const links = new Map(workbook.links(sheet).map((l) => [cellKey(l.row, l.col), l.url]));
  for (const op of fillOps(
    sheet,
    viewOf(workbook, sheet),
    source,
    target,
    { series: true, toggle },
    links,
  )) {
    workbook.apply(op);
  }
  const view = viewOf(workbook, sheet);
  const input = (row: number, col: number) =>
    view.cells.find((c) => c.row === row && c.col === col)?.input;
  return { workbook, view, input };
}

const set = (sheet: string, row: number, col: number, input: string): Op => ({
  type: 'setCell',
  sheet,
  row,
  col,
  input,
});

describe('the fill handle', () => {
  test('goes the way it is dragged further, or cuts back inside', () => {
    const source = range(1, 1, 2, 2);
    expect(fillTarget(source, { row: 6, col: 3 })).toEqual(range(1, 1, 6, 2));
    expect(fillTarget(source, { row: 3, col: 6 })).toEqual(range(1, 1, 2, 6));
    expect(fillTarget(source, { row: 0, col: 1 })).toEqual(range(0, 1, 2, 2));
    expect(fillTarget(source, { row: 1, col: 2 })).toEqual(range(1, 1, 1, 2));
    expect(fillTarget(source, { row: 2, col: 2 })).toEqual(source);
  });

  test('copies formats and each cell’s borders, and moves formulas', () => {
    const { input, view, workbook } = filled(
      (sheet) => [
        set(sheet, 0, 0, '1'),
        set(sheet, 1, 0, '2'),
        set(sheet, 2, 0, '3'),
        set(sheet, 0, 1, '=A1*2'),
        { type: 'setFormat', sheet, range: range(0, 1), format: { bold: true } },
        { type: 'setBorders', sheet, range: range(0, 1), borders: { bottom: BLACK } },
      ],
      range(0, 1),
      range(0, 1, 2, 1),
    );
    expect(input(1, 1)).toBe('=A2*2');
    expect(input(2, 1)).toBe('=A3*2');
    expect(view.formats.get(cellKey(2, 1))).toEqual({ bold: true });
    // A line under each cell, as the cell filled from has.
    expect(view.borders.horizontal.map((e) => e.row).toSorted()).toEqual([1, 2, 3]);
    workbook.free();
  });

  test('a date in a date format goes on by day and stays a date', () => {
    const { input, view, workbook } = filled(
      (sheet) => [set(sheet, 0, 0, '1/31/2027')],
      range(0, 0),
      range(0, 0, 2, 0),
    );
    expect(input(2, 0)).toBe('2/2/2027');
    expect(view.cells.find((c) => c.row === 1)?.display).toBe('2/1/2027');
    workbook.free();
  });

  test('dragged back inside clears the cells left out', () => {
    const { input, workbook } = filled(
      (sheet) => [set(sheet, 0, 0, 'a'), set(sheet, 1, 0, 'b'), set(sheet, 2, 0, 'c')],
      range(0, 0, 2, 0),
      range(0, 0),
    );
    expect([input(0, 0), input(1, 0), input(2, 0)]).toEqual(['a', undefined, undefined]);
    workbook.free();
  });

  test('double-clicked, fills down as far as the data beside, not over data', () => {
    const workbook = Workbook.create();
    const sheet = workbook.sheets()[0]?.id ?? '';
    for (let row = 0; row < 6; row++) workbook.apply(set(sheet, row, 0, String(row)));
    workbook.apply(set(sheet, 0, 1, 'x'));
    expect(fillDownTarget(viewOf(workbook, sheet), range(0, 1))).toEqual(range(0, 1, 5, 1));
    workbook.apply(set(sheet, 4, 1, 'taken'));
    expect(fillDownTarget(viewOf(workbook, sheet), range(0, 1))).toEqual(range(0, 1, 3, 1));
    // Nothing beside: nowhere to fill.
    expect(fillDownTarget(viewOf(workbook, sheet), range(0, 4))).toBeUndefined();
    workbook.free();
  });

  test('copies the cells’ links', () => {
    const { workbook } = filled(
      (sheet) => [
        set(sheet, 0, 0, 'Docs'),
        { type: 'setLink', sheet, row: 0, col: 0, url: 'https://example.com/' },
        set(sheet, 0, 1, 'plain'),
      ],
      range(0, 0, 0, 1),
      range(0, 0, 2, 1),
    );
    const sheet = workbook.sheets()[0]?.id ?? '';
    expect(workbook.links(sheet).map(({ row, col, url }) => [row, col, url])).toEqual([
      [0, 0, 'https://example.com/'],
      [1, 0, 'https://example.com/'],
      [2, 0, 'https://example.com/'],
    ]);
    workbook.free();
  });

  test('merges again each copy of a merged cell that fits, unmerging what it fills over', () => {
    const { workbook, input } = filled(
      (sheet) => [
        set(sheet, 0, 0, 'm'),
        { type: 'merge', sheet, range: range(0, 0, 0, 1), how: 'all' },
        { type: 'merge', sheet, range: range(3, 1, 4, 2), how: 'all' },
      ],
      range(0, 0, 0, 1),
      range(0, 0, 3, 1),
    );
    const sheet = workbook.sheets()[0]?.id ?? '';
    expect(workbook.merges(sheet)).toEqual([
      range(0, 0, 0, 1),
      range(1, 0, 1, 1),
      range(2, 0, 2, 1),
      range(3, 0, 3, 1),
    ]);
    expect([input(1, 0), input(3, 0)]).toEqual(['m', 'm']);
    workbook.free();
  });
});
