import { type CellLook, TEXT_PADDING } from './cellStyle.ts';
import { FormulaText } from './formula/FormulaText.tsx';
import { isFormula } from './formula/tokens.ts';

/**
 * The text being typed in a cell, as Sheets' in-cell editor shows it: over the cells to its
 * right as it grows, and at the view's edge wrapped onto more lines, growing down. A cell set to
 * wrap wraps at its own width.
 */
export function CellEditor({
  text,
  look,
  width,
  height,
  room,
}: {
  text: string;
  look: CellLook;
  width: number;
  height: number;
  /** How far there is to the view's edge on the right. */
  room: number;
}) {
  return (
    <span
      className="grid-editor"
      style={{
        ...look.text,
        width: 'max-content',
        height: 'auto',
        minWidth: width,
        maxWidth: look.wrap === 'wrap' ? width : Math.max(width, room),
        minHeight: height,
        maxHeight: 'none',
        justifyContent: look.box.justifyContent,
        paddingInline: Math.min(TEXT_PADDING, (width - 1) / 2),
      }}
    >
      <span>{isFormula(text) ? <FormulaText text={text} /> : text}</span>
    </span>
  );
}
