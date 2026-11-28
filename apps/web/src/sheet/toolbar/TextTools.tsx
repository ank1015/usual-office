// Text: font, size, bold, italic, strikethrough, text colour; and the cells' fill colour.

import type { FormatPatch } from '@usual-office/core';
import { type CSSProperties, type KeyboardEvent, useRef, useState } from 'react';

import { DEFAULT_FONT, DEFAULT_FONT_SIZE, fontStack } from '../cellStyle.ts';
import { type Editor, useEditor } from '../editor.tsx';
import type { Shortcut } from '../shortcuts.ts';
import { ColorPicker } from './ColorPicker.tsx';
import { activeFormat, formatSelection } from './actions.ts';
import { MenuDivider, MenuItem, PopupTool, Tool } from './tools.tsx';

/** The font menu's fonts after the default, as the mock lists them. */
const FONTS = ['Arial', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana', 'Trebuchet MS'];

/** The sizes the − and + buttons step through, as Sheets' font size list. */
const SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 18, 24, 36, 48, 72, 96];
const MIN_SIZE = 1;
const MAX_SIZE = 400;
/** Past the list, + and − step by the list's last step, up to the largest size. */
const SIZE_STEP_PAST_LIST = 24;

/** Sheets' default text colour, shown under Text color for a cell with none set. */
const DEFAULT_TEXT_COLOR = '#000000';

const IS_MAC = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '');

/** The size after `size`, going up or down: the next in Sheets' list, then on by steps. */
export function stepSize(size: number, direction: 1 | -1): number {
  const first = SIZES[0] ?? MIN_SIZE;
  const last = SIZES.at(-1) ?? MAX_SIZE;
  if (direction === 1) {
    if (size < first) return Math.min(first, Math.floor(size) + 1);
    const next = SIZES.find((s) => s > size);
    if (next !== undefined) return next;
    return Math.min(
      MAX_SIZE,
      last + Math.floor((size - last) / SIZE_STEP_PAST_LIST + 1) * SIZE_STEP_PAST_LIST,
    );
  }
  if (size <= first) return Math.max(MIN_SIZE, Math.ceil(size) - 1);
  if (size > last) {
    const below = last + Math.ceil((size - last) / SIZE_STEP_PAST_LIST - 1) * SIZE_STEP_PAST_LIST;
    return Math.max(last, below);
  }
  return SIZES.findLast((s) => s < size) ?? first;
}

/**
 * Sets format attributes on the selection, or on the edited cell alone while a cell is being
 * edited (the shortcuts work then, on that cell), as one change.
 */
function setFormat(editor: Editor, format: FormatPatch, editing = false) {
  if (!editing) {
    formatSelection(editor, format);
    return;
  }
  const { row, col } = editor.selection.active;
  const range = { startRow: row, startCol: col, endRow: row, endCol: col };
  editor.apply({ type: 'setFormat', sheet: editor.sheet, range, format });
  editor.focusGrid();
}

type Toggle = 'bold' | 'italic' | 'underline' | 'strikethrough';

/** As Sheets: on everywhere when the active cell lacks it, otherwise off everywhere. */
function toggle(editor: Editor, attribute: Toggle, editing = false) {
  const on = activeFormat(editor)[attribute] === true;
  setFormat(editor, { [attribute]: on ? null : true }, editing);
}

function activeSize(editor: Editor) {
  return activeFormat(editor).fontSize ?? DEFAULT_FONT_SIZE;
}

function step(editor: Editor, direction: 1 | -1, editing = false) {
  const size = activeSize(editor);
  const next = stepSize(size, direction);
  if (next !== size) setFormat(editor, { fontSize: next }, editing);
  else editor.focusGrid();
}

/**
 * A shortcut for the selection, and the same keys while a cell is edited, for that cell: the
 * registry runs the first that applies, so the one without `whileEditing` comes first.
 */
function onSelectionOrEditedCell(
  keys: string[],
  run: (editor: Editor, editing: boolean) => void,
): Shortcut[] {
  return [
    { keys, run: (editor) => run(editor, false) },
    { keys, run: (editor) => run(editor, true), whileEditing: true },
  ];
}

export const textShortcuts: Shortcut[] = [
  ...onSelectionOrEditedCell(['mod+b'], (e, editing) => toggle(e, 'bold', editing)),
  ...onSelectionOrEditedCell(['mod+i'], (e, editing) => toggle(e, 'italic', editing)),
  ...onSelectionOrEditedCell(['mod+u'], (e, editing) => toggle(e, 'underline', editing)),
  // Alt+Shift+5 gives `%` (or `5`, on some layouts); a Mac's is ⌘+Shift+X.
  ...onSelectionOrEditedCell(
    ['alt+shift+%', 'alt+shift+5', ...(IS_MAC ? ['mod+shift+x'] : [])],
    (e, editing) => toggle(e, 'strikethrough', editing),
  ),
  // With Shift, `.` and `,` are `>` and `<` on most layouts.
  ...onSelectionOrEditedCell(['mod+shift+>', 'mod+shift+.'], (e, editing) => step(e, 1, editing)),
  ...onSelectionOrEditedCell(['mod+shift+<', 'mod+shift+,'], (e, editing) => step(e, -1, editing)),
];

export function TextTools() {
  const editor = useEditor();
  const format = activeFormat(editor);
  const font = format.fontFamily ?? DEFAULT_FONT;
  return (
    <>
      <PopupTool
        label="Font"
        className="font-tool"
        popupClassName="font-menu"
        content={<span className="font-name">{font}</span>}
      >
        {({ close }) => (
          <>
            {[DEFAULT_FONT, ...FONTS].map((name) => (
              <FontItem
                key={name}
                name={name}
                checked={name === font}
                divider={name === DEFAULT_FONT}
                onSelect={() => {
                  formatSelection(editor, { fontFamily: name });
                  close();
                }}
              />
            ))}
          </>
        )}
      </PopupTool>
      <span className="tool-divider" />
      <FontSize />
      <span className="tool-divider" />
      <Tool
        label="Bold"
        icon="bold"
        pressed={format.bold === true}
        onClick={() => toggle(editor, 'bold')}
      />
      <Tool
        label="Italic"
        icon="italic"
        pressed={format.italic === true}
        onClick={() => toggle(editor, 'italic')}
      />
      <Tool
        label="Strikethrough"
        icon="strike"
        pressed={format.strikethrough === true}
        onClick={() => toggle(editor, 'strikethrough')}
      />
      <ColorTool
        label="Text color"
        className="text-color-tool"
        icon="textcolor"
        value={format.textColor}
        shown={format.textColor ?? DEFAULT_TEXT_COLOR}
        onPick={(color) => formatSelection(editor, { textColor: color })}
      />
      <span className="tool-divider" />
      <ColorTool
        label="Fill color"
        className="fill-color-tool"
        icon="fill"
        value={format.fillColor}
        shown={format.fillColor ?? 'transparent'}
        onPick={(color) => formatSelection(editor, { fillColor: color })}
      />
    </>
  );
}

function FontItem({
  name,
  checked,
  divider,
  onSelect,
}: {
  name: string;
  checked: boolean;
  divider: boolean;
  onSelect: () => void;
}) {
  return (
    <>
      <MenuItem checked={checked} style={{ fontFamily: fontStack(name) }} onSelect={onSelect}>
        {name}
      </MenuItem>
      {divider ? <MenuDivider /> : null}
    </>
  );
}

function ColorTool({
  label,
  className,
  icon,
  value,
  shown,
  onPick,
}: {
  label: string;
  className: string;
  icon: 'textcolor' | 'fill';
  value: string | undefined;
  shown: string;
  onPick: (color: string | null) => void;
}) {
  return (
    <PopupTool
      label={label}
      icon={icon}
      className={className}
      caret={false}
      role="dialog"
      style={{ '--swatch': shown } as CSSProperties}
    >
      {({ close }) => (
        <ColorPicker
          value={value}
          onPick={(color) => {
            onPick(color);
            close();
          }}
        />
      )}
    </PopupTool>
  );
}

/** A size a person typed, when it is one: a number of points from 1 to 400. */
function parseSize(text: string): number | undefined {
  const trimmed = text.trim();
  if (!/^(\d+\.?\d*|\.\d+)$/.test(trimmed)) return undefined;
  const size = Number(trimmed);
  return size >= MIN_SIZE && size <= MAX_SIZE ? size : undefined;
}

/** − , the size's text box, and +. The box applies what is typed on Enter or on leaving it. */
function FontSize() {
  const editor = useEditor();
  const size = activeSize(editor);
  const [draft, setDraft] = useState<string>();
  // Escape leaves the box without applying what was typed.
  const discard = useRef(false);

  function leave() {
    const text = draft;
    setDraft(undefined);
    if (discard.current) {
      discard.current = false;
      return;
    }
    if (text === undefined) return;
    const typed = parseSize(text);
    // Not given the keyboard back here: the box may be left for another input.
    if (typed !== undefined) {
      editor.apply(
        editor.ranges.map((range) => ({
          type: 'setFormat',
          sheet: editor.sheet,
          range,
          format: { fontSize: typed },
        })),
      );
    }
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      discard.current = e.key === 'Escape';
      // Leaving the box applies the size (see `leave`).
      editor.focusGrid();
    }
  }

  return (
    <div className="font-size-tools" role="group" aria-label="Font size">
      <Tool label="Decrease font size" icon="minus" onClick={() => step(editor, -1)} />
      <input
        aria-label="Font size"
        inputMode="decimal"
        value={draft ?? String(size)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onKeyDown={onKey}
        onBlur={leave}
      />
      <Tool label="Increase font size" icon="plus" onClick={() => step(editor, 1)} />
    </div>
  );
}
