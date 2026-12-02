import { type Edit, splitSelection } from '../edits.ts';
import type { DocIndex, DocSelection } from '../model.ts';
import { insertEdit } from './insertEdit.ts';

export function pageBreak(
  index: DocIndex,
  sheet: string,
  selection: DocSelection,
): Edit | undefined {
  const { start, end } = index.ordered(selection);
  if (
    !index.doc.blocks.some((block) => block.kind === 'paragraph' && block.id === start.paragraph)
  ) {
    return undefined;
  }
  const edit = splitSelection(index, sheet, start, end);
  edit.ops.push({
    type: 'setParagraph',
    sheet,
    paragraph: edit.selection.focus.paragraph,
    settings: { pageBreakBefore: true },
  });
  return edit;
}

export function insertPageBreak() {
  insertEdit(pageBreak);
}
