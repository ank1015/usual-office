// Moving lists of operations past each other with the engine's transform (decision 0011): a
// device's pending changes past others' placed before them, and the steps of undo and redo
// past others' changes, so that undo only undoes the person's own.

import type { Op, Workbook } from '@usual-office/core';

/**
 * Kinds of operation that move no place and take nothing away: past them, every operation is
 * applied as it is (decision 0011), so nothing need be moved. What people do most (typing,
 * formatting) is among them.
 */
const IN_PLACE = new Set<Op['type']>([
  'setCell',
  'clearCells',
  'setFormat',
  'clearFormat',
  'setBorders',
  'clearSelection',
  'applyBorderPreset',
  'applyCellStyle',
  'setNote',
  'setLink',
  'setColumnWidth',
  'setRowHeight',
  'setCheckboxes',
  'toggleCheckboxes',
]);

/** Whether other operations are moved past these as they are. */
export function inPlace(ops: readonly Op[]): boolean {
  return ops.every((op) => IN_PLACE.has(op.type));
}

/**
 * Two lists of operations made on `book` as it is, `later` placed after `earlier` in the order:
 * gives `later` as it is applied after `earlier`, and `earlier` as it is applied after `later`
 * (`pastFirst` false: it stays the earlier in the order). The engine reads `book` for both;
 * operations after the first of a list were made on the workbook with the first applied, which
 * it does not have: what they name is moved all the same.
 */
export function cross(book: Workbook, later: Op[], earlier: Op[]): [Op[], Op[]] {
  if (later.length === 0 || earlier.length === 0) return [later, earlier];
  const [first, ...rest] = later;
  if (first === undefined) return [later, earlier];
  if (rest.length > 0) {
    const [moved, past] = cross(book, [first], earlier);
    const [others, after] = cross(book, rest, past);
    return [[...moved, ...others], after];
  }
  const [past, ...pastRest] = earlier;
  if (past === undefined) return [later, earlier];
  if (pastRest.length > 0) {
    const [moved, pastMoved] = cross(book, later, [past]);
    const [after, restMoved] = cross(book, moved, pastRest);
    return [after, [...pastMoved, ...restMoved]];
  }
  return [book.transform(first, past, true), book.transform(past, first, false)];
}

/** A step of undo or redo: the operations that go back (or forward), and the sheet it was on. */
export type Step = {
  ops: Op[];
  sheet: string;
  /** Changes applied in one group are one step (`ApplyOptions` in `sheet/editor.tsx`). */
  group?: string | undefined;
};

/**
 * Steps of undo (or redo), the next to apply last, moved past others' changes `past`, which
 * were made on `book` as it is: each then undoes what it did, where it now is. A step whose
 * every operation is gone (what it put back was deleted) goes.
 */
export function moveSteps(book: Workbook, steps: readonly Step[], past: Op[]): Step[] {
  if (steps.length === 0 || inPlace(past)) return steps.slice();
  const moved: Step[] = [];
  let theirs = past;
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (step === undefined) continue;
    const [mine, after] = cross(book, step.ops, theirs);
    if (mine.length > 0) moved.unshift({ ...step, ops: mine });
    theirs = after;
    // What is left of the change moves nothing: the earlier steps stay as they are.
    if (inPlace(theirs)) {
      moved.unshift(...steps.slice(0, i));
      break;
    }
  }
  return moved;
}
