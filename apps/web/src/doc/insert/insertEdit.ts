import { docView } from '../docState.ts';
import type { Edit } from '../edits.ts';
import type { DocIndex, DocSelection } from '../model.ts';

/** Reads the editing selection too, so a shortcut catches a caret move before selectionchange. */
export function insertTarget() {
  const { finder, sheet } = docView();
  const index = finder?.current();
  const selection = finder?.selection();
  if (finder === undefined || sheet === undefined || index === undefined || selection === undefined)
    return undefined;
  return { finder, sheet, index, selection };
}

export function insertEdit(
  make: (index: DocIndex, sheet: string, at: DocSelection) => Edit | undefined,
) {
  const target = insertTarget();
  if (target === undefined) return false;
  const { finder, index, sheet, selection } = target;
  const edit = make(index, sheet, selection);
  return edit !== undefined && finder.perform(edit);
}
