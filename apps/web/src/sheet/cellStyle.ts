// How a cell's format shows: its box and its text, as CSS. Every format attribute the engine
// keeps is drawn here, so that a feature that sets one (the toolbar, paste, paint format)
// needs nothing more to show it.

import type { CellFormat, Value } from '@usual-office/core';
import type { CSSProperties } from 'react';

/** The default font, and the one the toolbar shows for a cell with none set. */
export const DEFAULT_FONT = 'Inter';
/** The default size in points. */
export const DEFAULT_FONT_SIZE = 10;

const FALLBACK: Record<string, string> = {
  Inter: 'Inter, system-ui, sans-serif',
  Georgia: 'Georgia, serif',
  'Times New Roman': '"Times New Roman", Times, serif',
  'Courier New': '"Courier New", Courier, monospace',
};

export function fontStack(family: string) {
  return FALLBACK[family] ?? `"${family}", ${FALLBACK['Inter']}`;
}

export type CellLook = {
  /** For the cell's box: its fill and how its text sits. */
  box: CSSProperties;
  /** For the text. */
  text: CSSProperties;
  /** The horizontal alignment used, given or by the value's kind. */
  align: 'left' | 'center' | 'right';
  wrap: 'overflow' | 'wrap' | 'clip';
};

/** Numbers right, booleans and errors centred, text left: as Sheets aligns by default. */
function naturalAlign(value: Value | undefined): CellLook['align'] {
  if (value === undefined) return 'left';
  if (value.type === 'number') return 'right';
  if (value.type === 'bool' || value.type === 'error') return 'center';
  return 'left';
}

export function cellLook(format: CellFormat | undefined, value: Value | undefined): CellLook {
  const f = format ?? {};
  const align = f.horizontalAlign ?? naturalAlign(value);
  const wrap = f.wrap ?? 'overflow';
  const box: CSSProperties = {};
  const text: CSSProperties = {};
  if (f.fillColor !== undefined) box.background = f.fillColor;
  if (f.textColor !== undefined) text.color = f.textColor;
  if (f.fontFamily !== undefined) text.fontFamily = fontStack(f.fontFamily);
  if (f.fontSize !== undefined) text.fontSize = `${f.fontSize}pt`;
  if (f.bold === true) text.fontWeight = 600;
  if (f.italic === true) text.fontStyle = 'italic';
  const lines = [
    f.underline === true ? 'underline' : '',
    f.strikethrough === true ? 'line-through' : '',
  ]
    .filter(Boolean)
    .join(' ');
  if (lines !== '') text.textDecorationLine = lines;
  text.textAlign = align;
  // Vertical alignment: the box is a column; bottom is the default, as in Sheets.
  box.justifyContent =
    f.verticalAlign === 'top' ? 'flex-start' : f.verticalAlign === 'middle' ? 'center' : 'flex-end';
  if (wrap === 'wrap') {
    text.whiteSpace = 'normal';
    text.overflowWrap = 'anywhere';
    text.height = 'auto';
    text.maxHeight = '100%';
    text.lineHeight = 1.25;
  }
  if (f.rotation !== undefined) {
    if (f.rotation === 'vertical') {
      text.writingMode = 'vertical-rl';
      text.textOrientation = 'upright';
      text.letterSpacing = '-0.1em';
    } else if (f.rotation !== 0) {
      text.transform = `rotate(${-f.rotation}deg)`;
      text.transformOrigin = 'center';
    }
  }
  return { box, text, align, wrap };
}
