// Paint format, as in Sheets: a click takes the selection's format and borders, and the next
// selection made gets them, once. Pressed while it waits; Escape or a second click cancels.

import { useEffect, useState, useSyncExternalStore } from 'react';

import { paintSelection, painting, snapshot, subscribe, togglePaint } from '../clipboard.ts';
import { useEditor } from '../editor.tsx';
import { Tool } from './tools.tsx';

export function PaintFormatTool() {
  const editor = useEditor();
  const waiting = painting(useSyncExternalStore(subscribe, snapshot), editor);
  // A selection dragged with the pointer is made when the button is let go, not before.
  const [pressed, setPressed] = useState(false);

  useEffect(() => {
    if (!waiting) return;
    const press = () => setPressed(true);
    const release = () => setPressed(false);
    // Captured, so it is known before the grid's own handler changes the selection.
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => {
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };
  }, [waiting]);

  useEffect(() => {
    if (waiting && !pressed) paintSelection(editor);
  }, [waiting, pressed, editor]);

  return (
    <Tool label="Paint format" icon="paint" pressed={waiting} onClick={() => togglePaint(editor)} />
  );
}
