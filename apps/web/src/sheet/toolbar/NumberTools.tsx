// Number formats: currency, percent, decimal places, and the 123 menu of every format.

import {
  changeDecimals,
  type CellView,
  formatNumber,
  type NumberFormat,
  type NumberFormatKind,
} from '@usual-office/core';
import { type ReactNode, useState } from 'react';

import { type Editor, useEditor } from '../editor.tsx';
import type { Shortcut } from '../shortcuts.ts';
import { activeFormat, formatSelection } from './actions.ts';
import { NumberFormatDialog } from './NumberFormatDialog.tsx';
import { MenuDivider, MenuItem, PopupTool, Tool } from './tools.tsx';
import './numberFormats.css';

/** The active cell, when it has an input. */
export function activeCell(editor: Editor): CellView | undefined {
  const { row, col } = editor.selection.active;
  return editor.view.cells.find((c) => c.row === row && c.col === col);
}

function setKind(editor: Editor, kind: NumberFormatKind) {
  formatSelection(editor, { numberFormat: { kind } });
}

function changePlaces(editor: Editor, more: boolean) {
  const next = changeDecimals(activeFormat(editor).numberFormat, activeCell(editor)?.value, more);
  if (next === undefined) editor.focusGrid();
  else formatSelection(editor, { numberFormat: next });
}

// Sheets' shortcuts. With Shift, the key is the digit's symbol on a US keyboard.
export const numberShortcuts: Shortcut[] = (
  [
    ['1', '!', 'number'],
    ['2', '@', 'time'],
    ['3', '#', 'date'],
    ['4', '$', 'currency'],
    ['5', '%', 'percent'],
    ['6', '^', 'scientific'],
  ] as const
).map(([digit, symbol, kind]) => ({
  keys: [`mod+shift+${digit}`, `mod+shift+${symbol}`],
  run: (editor) => setKind(editor, kind),
}));

/** 26 September 2008, 15:59:00: the moment Sheets' menu shows its examples with. */
const MOMENT = 39_717 + (15 * 3600 + 59 * 60) / 86_400;

/** The menu's kinds, in groups, with the number each one's example shows. */
const KINDS: { kind: NumberFormatKind; label: string; example: number }[][] = [
  [
    { kind: 'number', label: 'Number', example: 1000.12 },
    { kind: 'percent', label: 'Percent', example: 0.1012 },
    { kind: 'scientific', label: 'Scientific', example: 1010.12 },
  ],
  [
    { kind: 'accounting', label: 'Accounting', example: -1000.12 },
    { kind: 'financial', label: 'Financial', example: -1000.12 },
    { kind: 'currency', label: 'Currency', example: 1000.12 },
    { kind: 'currencyRounded', label: 'Currency rounded', example: 1000.12 },
  ],
  [
    { kind: 'date', label: 'Date', example: MOMENT },
    { kind: 'time', label: 'Time', example: MOMENT },
    { kind: 'dateTime', label: 'Date time', example: MOMENT },
    { kind: 'duration', label: 'Duration', example: 1 + 60 / 86_400 },
  ],
];

export function NumberTools() {
  const editor = useEditor();
  const [custom, setCustom] = useState(false);
  const format: NumberFormat | undefined = activeFormat(editor).numberFormat;
  const checked = format?.kind ?? 'automatic';

  return (
    <>
      <Tool label="Format as currency" onClick={() => setKind(editor, 'currency')}>
        $
      </Tool>
      <Tool label="Format as percent" icon="pct" onClick={() => setKind(editor, 'percent')} />
      <Tool label="Decrease decimal places" onClick={() => changePlaces(editor, false)}>
        .0<span className="decimal-arrow">←</span>
      </Tool>
      <Tool label="Increase decimal places" onClick={() => changePlaces(editor, true)}>
        .00<span className="decimal-arrow">→</span>
      </Tool>
      <PopupTool label="More formats" content="123" popupClassName="number-formats">
        {({ close }) => (
          <>
            <MenuItem
              checked={checked === 'automatic'}
              onSelect={() => {
                close();
                formatSelection(editor, { numberFormat: null });
              }}
            >
              Automatic
            </MenuItem>
            <MenuItem
              checked={checked === 'text'}
              onSelect={() => {
                close();
                setKind(editor, 'text');
              }}
            >
              Plain text
            </MenuItem>
            {KINDS.map((group) => (
              <Group key={group[0]?.kind}>
                {group.map(({ kind, label, example }) => (
                  <MenuItem
                    key={kind}
                    checked={checked === kind}
                    shortcut={formatNumber(example, { kind }).text.trim()}
                    onSelect={() => {
                      close();
                      setKind(editor, kind);
                    }}
                  >
                    {label}
                  </MenuItem>
                ))}
              </Group>
            ))}
            <MenuDivider />
            <MenuItem
              onSelect={() => {
                close();
                setCustom(true);
              }}
            >
              Custom number format…
            </MenuItem>
          </>
        )}
      </PopupTool>
      {custom ? (
        <NumberFormatDialog
          format={format}
          value={activeCell(editor)?.value}
          onApply={(pattern) => {
            setCustom(false);
            formatSelection(editor, { numberFormat: { kind: 'custom', pattern } });
          }}
          onClose={() => {
            setCustom(false);
            editor.focusGrid();
          }}
        />
      ) : null}
    </>
  );
}

function Group({ children }: { children: ReactNode }) {
  return (
    <>
      <MenuDivider />
      {children}
    </>
  );
}
