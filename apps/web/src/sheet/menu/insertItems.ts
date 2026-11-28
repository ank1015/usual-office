// Links, comments and charts, from the grid's menu.

import { insertChart } from '../chart/insertChart.ts';
import { COMMENT_KEYS, insertComment } from '../comments/threads.ts';
import type { Editor } from '../editor.tsx';
import { openLinkBox } from '../links/links.ts';
import type { MenuEntry } from './entries.ts';

export function insertItems(editor: Editor): MenuEntry[] {
  return [
    { label: 'Insert link', run: () => openLinkBox(editor) },
    { label: 'Comment', shortcut: COMMENT_KEYS, run: () => insertComment(editor) },
    { label: 'Insert chart', run: () => insertChart(editor) },
  ];
}
