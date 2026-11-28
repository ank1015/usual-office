// Links and comments, from the grid's menu.

import type { Editor } from '../editor.tsx';
import type { MenuEntry } from './entries.ts';

export function insertItems(_editor: Editor): MenuEntry[] {
  return [{ label: 'Insert link' }, { label: 'Comment' }];
}
