// Horizontal and vertical alignment, wrapping, rotation.

import type { CellFormat, FormatPatch } from '@usual-office/core';
import { type ReactNode, useState } from 'react';

import { type Editor, useEditor } from '../editor.tsx';
import type { Shortcut } from '../shortcuts.ts';
import { SheetIcon, type SheetIconName } from '../SheetIcon.tsx';
import { activeFormat, formatSelection } from './actions.ts';
import { PopupTool } from './tools.tsx';
import '../cellFormat.css';

type Choice<T> = { label: string; value: T; icon: ReactNode; shortcut?: string };

const iconOf = (name: SheetIconName) => <SheetIcon name={name} />;

const HORIZONTAL: Choice<NonNullable<CellFormat['horizontalAlign']>>[] = [
  { label: 'Left', value: 'left', icon: iconOf('align-left'), shortcut: 'l' },
  { label: 'Center', value: 'center', icon: iconOf('align-center'), shortcut: 'e' },
  { label: 'Right', value: 'right', icon: iconOf('align-right'), shortcut: 'r' },
];

const VERTICAL: Choice<NonNullable<CellFormat['verticalAlign']>>[] = [
  { label: 'Top', value: 'top', icon: iconOf('vtop') },
  { label: 'Middle', value: 'middle', icon: iconOf('vmid') },
  { label: 'Bottom', value: 'bottom', icon: iconOf('valign') },
];

const WRAP: Choice<NonNullable<CellFormat['wrap']>>[] = [
  { label: 'Overflow', value: 'overflow', icon: iconOf('overflow') },
  { label: 'Wrap', value: 'wrap', icon: iconOf('wrap') },
  { label: 'Clip', value: 'clip', icon: iconOf('clip') },
];

const glyph = (degrees: number) => (
  <span className="rotation-glyph" style={{ transform: `rotate(${-degrees}deg)` }}>
    A
  </span>
);

const ROTATION: Choice<NonNullable<CellFormat['rotation']>>[] = [
  { label: 'None', value: 0, icon: glyph(0) },
  { label: 'Tilt up', value: 45, icon: glyph(45) },
  { label: 'Tilt down', value: -45, icon: glyph(-45) },
  {
    label: 'Stack vertically',
    value: 'vertical',
    icon: (
      <span className="rotation-glyph rotation-stack">
        A<br />b
      </span>
    ),
  },
  { label: 'Rotate up', value: 90, icon: glyph(90) },
  { label: 'Rotate down', value: -90, icon: glyph(-90) },
];

const align = (value: 'left' | 'center' | 'right') => (editor: Editor) =>
  formatSelection(editor, { horizontalAlign: value });

export const alignShortcuts: Shortcut[] = HORIZONTAL.map(({ value, shortcut }) => ({
  keys: `mod+shift+${shortcut ?? ''}`,
  run: align(value),
}));

/** A row of icon choices in a menu, the one in effect checked. */
function Choices<T>({
  choices,
  current,
  onPick,
}: {
  choices: Choice<T>[];
  current: T;
  onPick: (value: T) => void;
}) {
  return (
    <div className="icon-row">
      {choices.map(({ label, value, icon }) => (
        <button
          key={label}
          type="button"
          role="menuitemradio"
          aria-label={label}
          aria-checked={value === current}
          tabIndex={-1}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => onPick(value)}
        >
          {icon}
        </button>
      ))}
    </div>
  );
}

/** A toolbar menu of icon choices: its button shows the active cell's. */
function ChoiceTool<T>({
  label,
  choices,
  current,
  patch,
  content,
  renderExtra,
}: {
  label: string;
  choices: Choice<T>[];
  current: T;
  patch: (value: T) => FormatPatch;
  /** What the button shows, when not the active cell's choice's icon. */
  content?: ReactNode;
  renderExtra?: (close: () => void) => ReactNode;
}) {
  const editor = useEditor();
  const chosen = choices.find((choice) => choice.value === current);
  return (
    <PopupTool label={label} content={content ?? chosen?.icon ?? choices[0]?.icon}>
      {({ close }) => (
        <>
          <Choices
            choices={choices}
            current={current}
            onPick={(value) => {
              close();
              formatSelection(editor, patch(value));
            }}
          />
          {renderExtra?.(close)}
        </>
      )}
    </PopupTool>
  );
}

/** A rotation of any angle from -90 to 90 degrees, applied on Enter. */
function CustomAngle({ current, onSet }: { current: number; onSet: (degrees: number) => void }) {
  const [draft, setDraft] = useState<string>();
  return (
    <label className="custom-angle">
      Custom
      <input
        aria-label="Custom angle"
        type="number"
        min={-90}
        max={90}
        step={5}
        data-focusable
        value={draft ?? String(current)}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={() => setDraft(undefined)}
        onKeyDown={(e) => {
          // The menu's arrow keys move between its items; in here they change the angle.
          if (e.key !== 'Escape' && e.key !== 'Tab') e.stopPropagation();
          if (e.key !== 'Enter') return;
          e.preventDefault();
          const degrees = Number(e.currentTarget.value);
          if (e.currentTarget.value.trim() === '' || !Number.isFinite(degrees)) return;
          setDraft(undefined);
          onSet(Math.max(-90, Math.min(90, Math.round(degrees))));
        }}
      />
      °
    </label>
  );
}

export function AlignTools() {
  const editor = useEditor();
  const format = activeFormat(editor);
  const rotation = format.rotation ?? 0;
  return (
    <>
      <ChoiceTool
        label="Horizontal align"
        choices={HORIZONTAL}
        current={format.horizontalAlign ?? 'left'}
        patch={(horizontalAlign) => ({ horizontalAlign })}
      />
      <ChoiceTool
        label="Vertical align"
        choices={VERTICAL}
        current={format.verticalAlign ?? 'bottom'}
        patch={(verticalAlign) => ({ verticalAlign })}
      />
      <ChoiceTool
        label="Text wrapping"
        choices={WRAP}
        current={format.wrap ?? 'overflow'}
        patch={(wrap) => ({ wrap })}
      />
      <ChoiceTool
        label="Text rotation"
        choices={ROTATION}
        current={rotation}
        content={
          rotation === 0 ? (
            <SheetIcon name="rotate" />
          ) : typeof rotation === 'number' ? (
            glyph(rotation)
          ) : undefined
        }
        patch={(value) => ({ rotation: value === 0 ? null : value })}
        renderExtra={(close) => (
          <CustomAngle
            current={typeof rotation === 'number' ? rotation : 0}
            onSet={(degrees) => {
              close();
              formatSelection(editor, { rotation: degrees === 0 ? null : degrees });
            }}
          />
        )}
      />
    </>
  );
}
