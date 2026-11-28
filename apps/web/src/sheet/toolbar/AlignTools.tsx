// Horizontal and vertical alignment, wrapping, rotation.

import type { Shortcut } from '../shortcuts.ts';
import { Tool } from './tools.tsx';

export const alignShortcuts: Shortcut[] = [];

export function AlignTools() {
  return (
    <>
      <Tool label="Horizontal align" icon="align-left" caret />
      <Tool label="Vertical align" icon="valign" caret />
      <Tool label="Text wrapping" icon="overflow" caret />
      <Tool label="Text rotation" icon="rotate" caret />
    </>
  );
}
