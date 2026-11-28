// Borders and merging.

import type { Shortcut } from '../shortcuts.ts';
import { Tool } from './tools.tsx';

export const cellShortcuts: Shortcut[] = [];

export function CellTools() {
  return (
    <>
      <Tool label="Borders" icon="borders" />
      <Tool label="Merge cells" icon="merge" caret />
    </>
  );
}
