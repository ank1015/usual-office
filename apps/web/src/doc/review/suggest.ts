import type { Suggestion, Workbook } from '@usual-office/core';
import type { Edit } from '../edits.ts';
import { caretAt } from '../model.ts';

export function suggestEdit(book: Workbook, sheet: string, edit: Edit, mark: Suggestion): Edit {
  const ops = book.suggestEdits(sheet, edit.ops, mark);
  // Replacements can retain deleted text and paragraph breaks. Use the physical end
  // of the insertion the engine emitted for the caret after typing or pasting.
  const last = edit.ops.findLast((op) => op.type === 'insertText');
  const inserted = ops.findLast((op) => op.type === 'insertText');
  const focus = edit.selection.focus;
  if (
    inserted &&
    last &&
    last.paragraph === focus.paragraph &&
    last.at + last.text.length === focus.at &&
    edit.selection.anchor.paragraph === focus.paragraph &&
    edit.selection.anchor.at === focus.at
  )
    return {
      ops,
      selection: caretAt({ paragraph: inserted.paragraph, at: inserted.at + inserted.text.length }),
    };
  return { ops, selection: edit.selection };
}
