// The Data tab's keys, as Excel's: Ctrl+E Flash Fill, and Alt+↓ opening a validation list's
// dropdown in the active cell. (Excel's Ctrl+Shift+L is Home's Align Left here.)

import type { Shortcut } from '../../shortcuts.ts';
import { hasDropdown, openValidationList } from '../../validation/validationList.ts';
import { flashFill } from './duplicates.tsx';

export const dataShortcuts: Shortcut[] = [
  { keys: 'mod+e', run: flashFill },
  {
    keys: 'alt+arrowdown',
    when: (editor) => hasDropdown(editor, editor.selection.active),
    run: (editor) => openValidationList(editor.selection.active),
  },
];
