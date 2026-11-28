// Links and comments, from the grid's menu.

import { COMMENT_KEYS, insertComment } from '../comments/threads.ts';
import type { Editor } from '../editor.tsx';
import type { MenuEntry } from './entries.ts';

export function insertItems(editor: Editor): MenuEntry[] {
  return [
    { label: 'Insert link' },
    { label: 'Comment', shortcut: COMMENT_KEYS, run: () => insertComment(editor) },
  ];
}
