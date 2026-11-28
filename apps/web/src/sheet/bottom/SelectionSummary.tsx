// The selection's summary at the bottom bar's right end, as Sheets has it: the sum of the
// selected numbers by default, or another statistic chosen from its menu.

import {
  type CellFormat,
  type CellView,
  formatNumber as engineFormatNumber,
  type NumberFormat,
  type Range,
} from '@usual-office/core';
import { useMemo } from 'react';

import { cellKey, useEditor } from '../editor.tsx';
import { contains } from '../gridSelection.ts';
import { MenuItem, PopupTool } from '../toolbar/tools.tsx';

export type Statistic = 'sum' | 'average' | 'min' | 'max' | 'count' | 'countNumbers';

const NAMES: Record<Statistic, string> = {
  sum: 'Sum',
  average: 'Average',
  min: 'Min',
  max: 'Max',
  count: 'Count',
  countNumbers: 'Count numbers',
};

const ORDER: Statistic[] = ['sum', 'average', 'min', 'max', 'count', 'countNumbers'];

type Totals = {
  count: number;
  numbers: number;
  sum: number;
  min: number;
  max: number;
  /** The number format of the first number selected: the statistics are shown in it. */
  format: NumberFormat | undefined;
};

/** What the selection holds; each cell counted once, however many ranges cover it. */
export function summarize(
  cells: CellView[],
  ranges: Range[],
  formats: ReadonlyMap<string, CellFormat> = new Map(),
): Totals {
  const totals: Totals = {
    count: 0,
    numbers: 0,
    sum: 0,
    min: Infinity,
    max: -Infinity,
    format: undefined,
  };
  for (const { row, col, value } of cells) {
    if (value.type === 'empty' || !ranges.some((range) => contains(range, row, col))) continue;
    totals.count++;
    if (value.type !== 'number') continue;
    if (totals.numbers === 0) totals.format = formats.get(cellKey(row, col))?.numberFormat;
    totals.numbers++;
    totals.sum += value.value;
    totals.min = Math.min(totals.min, value.value);
    totals.max = Math.max(totals.max, value.value);
  }
  return totals;
}

/**
 * A number as Sheets' automatic format shows it: thousands separated, up to ten significant
 * digits after the point, and without the noise of binary fractions (0.1 + 0.2).
 */
export function formatNumber(n: number): string {
  const clean = Number(n.toPrecision(15));
  const whole = clean === 0 ? 1 : Math.floor(Math.log10(Math.abs(clean))) + 1;
  const decimals = Math.min(10, Math.max(0, 10 - Math.max(1, whole)));
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: decimals }).format(clean);
}

function valueOf(statistic: Statistic, t: Totals): number {
  switch (statistic) {
    case 'sum':
      return t.sum;
    case 'average':
      return t.sum / t.numbers;
    case 'min':
      return t.min;
    case 'max':
      return t.max;
    case 'count':
      return t.count;
    case 'countNumbers':
      return t.numbers;
  }
}

const isMoreThanOneCell = (ranges: Range[]) =>
  ranges.some((r) => r.endRow > r.startRow || r.endCol > r.startCol) ||
  new Set(ranges.map((r) => `${r.startRow}:${r.startCol}`)).size > 1;

export function SelectionSummary({
  chosen,
  onChoose,
}: {
  chosen: Statistic;
  onChoose: (statistic: Statistic) => void;
}) {
  const { view, selection, ranges } = useEditor();
  const totals = useMemo(
    () => summarize(view.cells, [...selection.prior, selection.last], view.formats),
    [view.cells, view.formats, selection],
  );
  // As Sheets: nothing for one cell, or for cells with nothing in them.
  if (totals.count === 0 || !isMoreThanOneCell(ranges)) return null;

  // Without numbers, only the counts mean anything.
  const offered = totals.numbers === 0 ? ORDER.filter((s) => s.startsWith('count')) : ORDER;
  const shown = offered.includes(chosen) ? chosen : 'count';
  // As Sheets: in the first number's format. The counts are counts; with the automatic or the
  // text format, a number is shown as the automatic format shows it.
  const shownValue = (s: Statistic) => {
    const value = valueOf(s, totals);
    const { format } = totals;
    const plain =
      s === 'count' ||
      s === 'countNumbers' ||
      format === undefined ||
      format.kind === 'automatic' ||
      format.kind === 'text';
    return plain ? formatNumber(value) : engineFormatNumber(value, format).text;
  };
  const text = (s: Statistic) => `${NAMES[s]}: ${shownValue(s)}`;

  return (
    <PopupTool
      label={text(shown)}
      content={<span>{text(shown)}</span>}
      className="sheet-summary"
      popupLabel="Selection summary"
      popupClassName="summary-menu"
    >
      {({ close }) =>
        offered.map((s) => (
          <MenuItem
            key={s}
            checked={s === shown}
            onSelect={() => {
              onChoose(s);
              close();
            }}
          >
            {text(s)}
          </MenuItem>
        ))
      }
    </PopupTool>
  );
}
