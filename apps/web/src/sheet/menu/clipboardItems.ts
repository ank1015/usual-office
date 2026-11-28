// Cut, copy, paste, paste special; and clearing formats.

import type { Editor } from '../editor.tsx';
import type { Shortcut } from '../shortcuts.ts';
import { MOD } from '../toolbar/tools.tsx';
import type { MenuEntry } from './entries.ts';

export const clipboardShortcuts: Shortcut[] = [];

export function clipboardItems(_editor: Editor): MenuEntry[] {
  return [
    { label: 'Cut', shortcut: `${MOD}X` },
    { label: 'Copy', shortcut: `${MOD}C` },
    { label: 'Paste', shortcut: `${MOD}V` },
    { label: 'Paste special', submenu: [] },
  ];
}

export function clearFormattingItems(_editor: Editor): MenuEntry[] {
  return [{ label: 'Clear formatting', shortcut: `${MOD}\\` }];
}
