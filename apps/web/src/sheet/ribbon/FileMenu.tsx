// The File menu: Excel's opens a menu, not a tab (see spec/reference/excel/23-file-menu.jpg).
// Its items are made here when it opens, as any ribbon menu's (`MenuEntry`, in `menu.tsx`).

import type { Editor } from '../editor.tsx';
import type { MenuEntry } from './menu.tsx';

export function fileMenu(_editor: Editor): MenuEntry[] {
  return [];
}
