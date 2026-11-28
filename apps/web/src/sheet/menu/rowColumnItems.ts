// Inserting and deleting rows, columns and cells.

import type { Editor } from '../editor.tsx';
import type { Shortcut } from '../shortcuts.ts';
import type { MenuEntry } from './entries.ts';

export const rowColumnShortcuts: Shortcut[] = [];

export function rowColumnItems(editor: Editor): MenuEntry[] {
  const { last } = editor.selection;
  const rows = last.endRow - last.startRow + 1;
  const cols = last.endCol - last.startCol + 1;
  const r = rows === 1 ? '1 row' : `${rows} rows`;
  const c = cols === 1 ? '1 column' : `${cols} columns`;
  return [
    { label: `Insert ${r} above` },
    { label: `Insert ${r} below` },
    { label: `Insert ${c} left` },
    { label: `Insert ${c} right` },
    'divider',
    { label: rows === 1 ? 'Delete row' : `Delete rows ${last.startRow + 1} - ${last.endRow + 1}` },
    { label: cols === 1 ? 'Delete column' : 'Delete columns' },
    { label: 'Delete cells and shift up' },
  ];
}
