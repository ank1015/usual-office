// The Font box's list, as Excel's (34): "Most Recently Used", with the theme's fonts tagged
// Headings and Body, then "Office Fonts"; each section can be folded, each font is drawn in
// itself.

import { useState } from 'react';

import { DEFAULT_FONT, fontStack } from '../../cellStyle.ts';
import type { Editor } from '../../editor.tsx';
import { Icon } from '../Icon.tsx';
import { type MenuEntry, MenuItemView } from '../menu.tsx';
import { formatSelection } from './format.ts';

/** The theme's fonts: the body font is the cells' default. */
export const BODY_FONT = DEFAULT_FONT;
export const HEADINGS_FONT = 'Calibri Light';

export const OFFICE_FONTS = [
  'Arial',
  'Arial Black',
  'Calibri',
  'Calibri Light',
  'Cambria',
  'Candara',
  'Century Gothic',
  'Comic Sans MS',
  'Consolas',
  'Constantia',
  'Corbel',
  'Courier New',
  'Georgia',
  'Inter',
  'Segoe UI',
  'Tahoma',
  'Times New Roman',
  'Trebuchet MS',
  'Verdana',
];

/** What the Font box shows: the body font as "Calibri (Body)" when none is set. */
export function fontDisplayName(family: string | undefined) {
  return family === undefined ? `${BODY_FONT} (Body)` : family;
}

// Which sections are folded, kept while the editor is open.
const folded = { recent: false, office: true };

function Section({
  title,
  open,
  onToggle,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="x-font-section"
      aria-expanded={open}
      data-focusable
      tabIndex={-1}
      onPointerDown={(e) => e.preventDefault()}
      onClick={onToggle}
    >
      <span>{title}</span>
      <Icon icon={open ? 'chevron-up' : 'chevron-down'} size={12} />
    </button>
  );
}

function FontList({ editor, current }: { editor: Editor; current: string | undefined }) {
  const [state, setState] = useState(folded);
  const fold = (key: keyof typeof folded) => {
    folded[key] = !folded[key];
    setState({ ...folded });
  };
  const item = (name: string, family: string | null, note?: string) => (
    <MenuItemView
      key={`${name}${note ?? ''}`}
      entry={{
        label: name,
        ariaLabel: name,
        note,
        checked: family === null ? current === undefined : current === family,
        style: { fontFamily: fontStack(name) },
        run: () => formatSelection(editor, { fontFamily: family }),
      }}
    />
  );
  return (
    <>
      <Section title="Most Recently Used" open={!state.recent} onToggle={() => fold('recent')} />
      {state.recent ? null : (
        <>
          {item(HEADINGS_FONT, HEADINGS_FONT, 'Headings')}
          {item(BODY_FONT, null, 'Body')}
        </>
      )}
      <Section title="Office Fonts" open={!state.office} onToggle={() => fold('office')} />
      {state.office ? null : OFFICE_FONTS.map((name) => item(name, name))}
    </>
  );
}

export function fontEntries(editor: Editor, current: string | undefined): MenuEntry[] {
  return [
    {
      type: 'custom',
      label: 'Fonts',
      render: () => <FontList editor={editor} current={current} />,
    },
  ];
}
