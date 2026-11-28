import {
  cellStyleCatalog,
  type ClearMode,
  type ConditionalEffect,
  type FormatPatch,
  homeNumberFormat,
  type HomeNumberFormat,
} from '@usual-office/core';
import { useState } from 'react';

import { copyFromMenu, pasteFromMenu } from '../clipboard.ts';
import { useEditor } from '../editor.tsx';
import { deleteLines, insertLines } from '../menu/rowColumnItems.ts';
import { sortSheet } from '../menu/sortItems.ts';
import { openPanel } from '../panels.ts';
import { RibbonDialog, RibbonField } from '../ribbon/controls.tsx';
import { activeFormat, eachRange, formatSelection } from './actions.ts';
import { MenuItem, PopupTool, Tool } from './tools.tsx';

const clearModes: [ClearMode, string][] = [
  ['all', 'Clear all'],
  ['contents', 'Clear contents'],
  ['formats', 'Clear formats'],
  ['comments', 'Clear comments'],
  ['notes', 'Clear notes'],
];

const numberPresets: [HomeNumberFormat, string][] = [
  ['shortDate', 'Short date'],
  ['longDate', 'Long date'],
  ['comma', 'Comma style'],
  ['fraction', 'Fraction'],
  ['accountingDollar', 'Accounting dollar'],
  ['accountingPound', 'Accounting pound'],
  ['accountingEuro', 'Accounting euro'],
  ['accountingYuan', 'Accounting yuan'],
  ['accountingFranc', 'Accounting franc'],
  ['zip', 'ZIP code'],
  ['zipPlusFour', 'ZIP + 4'],
  ['phone', 'Phone number'],
  ['socialSecurity', 'Social Security number'],
];

export function readable(text: string) {
  return text.replace(/(^.|[A-Z])/g, (letter, _part, at: number) =>
    at === 0 ? letter.toUpperCase() : ` ${letter.toLowerCase()}`,
  );
}

export function HomeClipboard() {
  const editor = useEditor();
  return (
    <>
      <PopupTool label="Paste" content="Paste">
        {({ close }) =>
          [
            ['Paste', 'all'],
            ['Paste values', 'values'],
            ['Paste formatting', 'format'],
            ['Paste transposed', 'transposed'],
          ].map(([label, mode]) => (
            <MenuItem
              key={mode}
              onSelect={() => {
                close();
                if (mode === 'values' || mode === 'format' || mode === 'transposed')
                  void pasteFromMenu(editor, mode);
                else void pasteFromMenu(editor, 'all');
              }}
            >
              {label}
            </MenuItem>
          ))
        }
      </PopupTool>
      <Tool label="Cut" className="ribbon-label" onClick={() => copyFromMenu(editor, true)}>
        Cut
      </Tool>
      <Tool label="Copy" className="ribbon-label" onClick={() => copyFromMenu(editor, false)}>
        Copy
      </Tool>
    </>
  );
}

export function ExtraFont() {
  const editor = useEditor();
  const active = activeFormat(editor);
  const effects: [string, FormatPatch][] = [
    ['Underline', { underline: !active.underline }],
    ['Superscript', { baseline: active.baseline === 'superscript' ? null : 'superscript' }],
    ['Subscript', { baseline: active.baseline === 'subscript' ? null : 'subscript' }],
  ];
  return (
    <PopupTool label="Font effects" content="Effects">
      {({ close }) =>
        effects.map(([name, patch]) => (
          <MenuItem
            key={name}
            onSelect={() => {
              formatSelection(editor, patch);
              close();
            }}
          >
            {name}
          </MenuItem>
        ))
      }
    </PopupTool>
  );
}

export function HomeStyles() {
  const editor = useEditor();
  const [conditions, setConditions] = useState(false);
  return (
    <>
      <Tool
        label="Conditional Formatting"
        className="ribbon-label"
        onClick={() => setConditions(true)}
      >
        Conditional Formatting
      </Tool>
      <PopupTool label="Cell Styles" content="Cell Styles">
        {({ close }) =>
          cellStyleCatalog().map((style) => (
            <MenuItem
              key={JSON.stringify(style)}
              onSelect={() => {
                eachRange(editor, (range) => [
                  { type: 'applyCellStyle', sheet: editor.sheet, range, style },
                ]);
                close();
              }}
            >
              {style.type === 'accent'
                ? `Accent ${style.accent} · ${style.tint}%`
                : readable(style.type)}
            </MenuItem>
          ))
        }
      </PopupTool>
      <PopupTool label="Number presets" content="Number presets">
        {({ close }) =>
          numberPresets.map(([preset, label]) => (
            <MenuItem
              key={preset}
              onSelect={() => {
                formatSelection(editor, { numberFormat: homeNumberFormat(preset) });
                close();
              }}
            >
              {label}
            </MenuItem>
          ))
        }
      </PopupTool>
      {conditions ? <ConditionalRules close={() => setConditions(false)} /> : null}
    </>
  );
}

function ConditionalRules({ close }: { close: () => void }) {
  const editor = useEditor();
  const [kind, setKind] = useState('greaterThan');
  const [condition, setCondition] = useState('0');
  const [color, setColor] = useState('#e9dcfd');
  const valid =
    kind === 'greaterThan'
      ? condition.trim() !== '' && Number.isFinite(Number(condition))
      : kind === 'customFormula'
        ? condition.startsWith('=')
        : condition !== '' || kind !== 'contains';
  const format: FormatPatch = { fillColor: color };

  function apply() {
    let effect: ConditionalEffect;
    switch (kind) {
      case 'contains':
        effect = {
          type: 'condition',
          condition: { type: 'textContains', value: condition },
          format,
        };
        break;
      case 'duplicate':
        effect = { type: 'duplicate', unique: false, format };
        break;
      case 'unique':
        effect = { type: 'duplicate', unique: true, format };
        break;
      case 'rank':
        effect = { type: 'rank', bottom: false, percent: false, count: 10, format };
        break;
      case 'average':
        effect = { type: 'average', below: false, format };
        break;
      case 'dataBar':
        effect = { type: 'dataBar', color };
        break;
      case 'colorScale':
        effect = {
          type: 'colorScale',
          stops: [
            { at: { type: 'min' }, color: '#f6f1fc' },
            { at: { type: 'max' }, color },
          ],
        };
        break;
      case 'icons':
        effect = {
          type: 'icons',
          set: 'threeFlags',
          thresholds: [
            { type: 'percent', value: 33 },
            { type: 'percent', value: 67 },
          ],
          reverse: false,
        };
        break;
      case 'customFormula':
        effect = {
          type: 'condition',
          condition: { type: 'customFormula', formula: condition },
          format,
        };
        break;
      default:
        effect = {
          type: 'condition',
          condition: { type: 'greaterThan', value: Number(condition) },
          format,
        };
    }
    if (
      editor.apply({
        type: 'setConditionalRule',
        sheet: editor.sheet,
        rule: { id: crypto.randomUUID(), ranges: editor.ranges, effect },
      })
    ) {
      close();
      editor.focusGrid();
    }
  }

  return (
    <RibbonDialog title="Conditional Formatting" close={close} submit={apply} disabled={!valid}>
      <RibbonField label="Rule">
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="greaterThan">Greater than</option>
          <option value="contains">Text contains</option>
          <option value="duplicate">Duplicate values</option>
          <option value="unique">Unique values</option>
          <option value="rank">Top ten</option>
          <option value="average">Above average</option>
          <option value="dataBar">Data bar</option>
          <option value="colorScale">Color scale</option>
          <option value="icons">Icon set</option>
          <option value="customFormula">Custom formula</option>
        </select>
      </RibbonField>
      {['greaterThan', 'contains', 'customFormula'].includes(kind) ? (
        <RibbonField label={kind === 'customFormula' ? 'Formula' : 'Value'}>
          <input value={condition} onChange={(e) => setCondition(e.target.value)} />
        </RibbonField>
      ) : null}
      {kind === 'icons' ? null : (
        <RibbonField label="Color">
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        </RibbonField>
      )}
      <div className="ribbon-list" role="group" aria-label="Rules on this sheet">
        {editor.workbook.conditionalRules(editor.sheet).map((rule) => (
          <button
            type="button"
            key={rule.id}
            onClick={() =>
              editor.apply({ type: 'removeConditionalRule', sheet: editor.sheet, id: rule.id })
            }
          >
            Remove {readable(rule.effect.type)} rule
          </button>
        ))}
      </div>
    </RibbonDialog>
  );
}

export function HomeEditing() {
  const editor = useEditor();
  const [note, setNote] = useState<string>();
  const { sheet, ranges } = editor;
  const { row, col } = editor.selection.active;
  const clearNote = () => setNote(undefined);
  return (
    <>
      <PopupTool label="Insert or delete cells" content="Cells">
        {({ close }) => {
          const entries: [string, () => void][] = [
            ['Insert rows', () => insertLines(editor, 'row', false)],
            ['Insert columns', () => insertLines(editor, 'col', false)],
            ['Delete rows', () => deleteLines(editor, 'row')],
            ['Delete columns', () => deleteLines(editor, 'col')],
            [
              'Merge and center',
              () => eachRange(editor, (range) => [{ type: 'mergeAndCenter', sheet, range }]),
            ],
          ];
          return entries.map(([label, run]) => (
            <MenuItem
              key={label}
              onSelect={() => {
                run();
                close();
              }}
            >
              {label}
            </MenuItem>
          ));
        }}
      </PopupTool>
      <PopupTool label="Clear" content="Clear">
        {({ close }) =>
          clearModes.map(([mode, label]) => (
            <MenuItem
              key={mode}
              onSelect={() => {
                editor.apply({ type: 'clearSelection', sheet, ranges, mode });
                close();
              }}
            >
              {label}
            </MenuItem>
          ))
        }
      </PopupTool>
      <PopupTool label="Find and select" content="Find">
        {({ close }) => (
          <>
            <MenuItem
              onSelect={() => {
                close();
                openPanel('find');
              }}
            >
              Find
            </MenuItem>
            <MenuItem
              onSelect={() => {
                close();
                openPanel('replace');
              }}
            >
              Replace
            </MenuItem>
            <MenuItem
              onSelect={() => {
                sortSheet(editor, true);
                close();
              }}
            >
              Sort ascending
            </MenuItem>
            <MenuItem
              onSelect={() => {
                sortSheet(editor, false);
                close();
              }}
            >
              Sort descending
            </MenuItem>
          </>
        )}
      </PopupTool>
      <Tool
        label="Cell note"
        className="ribbon-label"
        onClick={() =>
          setNote(
            editor.workbook.notes(sheet).find((n) => n.row === row && n.col === col)?.text ?? '',
          )
        }
      >
        Note
      </Tool>
      {note === undefined ? null : (
        <RibbonDialog
          title="Cell note"
          close={clearNote}
          submit={() => {
            if (
              editor.apply({ type: 'setNote', sheet, row, col, text: note === '' ? null : note })
            ) {
              clearNote();
              editor.focusGrid();
            }
          }}
        >
          <RibbonField label="Note">
            <textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} />
          </RibbonField>
        </RibbonDialog>
      )}
    </>
  );
}
