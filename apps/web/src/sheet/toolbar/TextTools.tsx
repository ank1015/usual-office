// Text: font, size, bold, italic, strikethrough, text colour; and the cells' fill colour.

import type { Shortcut } from '../shortcuts.ts';
import { Tool } from './tools.tsx';

export const textShortcuts: Shortcut[] = [];

export function TextTools() {
  return (
    <>
      <Tool label="Font" className="font-tool" caret>
        Inter
      </Tool>
      <span className="tool-divider" />
      <div className="font-size-tools" role="group" aria-label="Font size">
        <Tool label="Decrease font size" icon="minus" />
        <input
          aria-label="Font size"
          aria-disabled="true"
          value="10"
          disabled
          onPointerDown={(e) => e.preventDefault()}
        />
        <Tool label="Increase font size" icon="plus" />
      </div>
      <span className="tool-divider" />
      <Tool label="Bold" icon="bold" pressed={false} />
      <Tool label="Italic" icon="italic" pressed={false} />
      <Tool label="Strikethrough" icon="strike" pressed={false} />
      <Tool label="Text color" icon="textcolor" className="text-color-tool" />
      <span className="tool-divider" />
      <Tool label="Fill color" icon="fill" className="fill-color-tool" />
    </>
  );
}
