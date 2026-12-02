// A place in a document's text kept where it is as others' changes come in (DOCS-LIVE-001):
// text put before it moves it on, text taken out before it moves it back, and a paragraph
// split or joined takes it with its text, as the engine moves others' places
// (DOCS-MODEL-007). So the caret does not jump while someone else writes.

import type { Op } from '@usual-office/core';

import { type DocIndex, type DocSelection, lengthOf, type Place } from './model.ts';

/** The paragraphs' order and lengths: all that moving a place needs. */
type Outline = { order: string[]; lengths: Map<string, number> };

function outlineOf(index: DocIndex): Outline {
  return {
    order: index.paragraphs.map((p) => p.id),
    lengths: new Map(index.paragraphs.map((p) => [p.id, lengthOf(p)])),
  };
}

const lengthIn = (outline: Outline, id: string) => outline.lengths.get(id) ?? 0;

/** Moves `place` past `op`, and the outline with it. */
function moveOne(outline: Outline, place: Place, op: Op, sheet: string): Place {
  if (!('sheet' in op) || op.sheet !== sheet) return place;
  const { order, lengths } = outline;
  switch (op.type) {
    case 'insertText': {
      lengths.set(op.paragraph, lengthIn(outline, op.paragraph) + op.text.length);
      // Text put at the caret goes after it: the caret stays before what others write there.
      if (place.paragraph === op.paragraph && op.at < place.at) {
        return { ...place, at: place.at + op.text.length };
      }
      return place;
    }
    case 'deleteText': {
      lengths.set(op.paragraph, lengthIn(outline, op.paragraph) - (op.to - op.from));
      if (place.paragraph !== op.paragraph || place.at <= op.from) return place;
      return { ...place, at: place.at >= op.to ? place.at - (op.to - op.from) : op.from };
    }
    case 'splitParagraph': {
      const length = lengthIn(outline, op.paragraph);
      lengths.set(op.paragraph, op.at);
      lengths.set(op.id, length - op.at);
      order.splice(order.indexOf(op.paragraph) + 1, 0, op.id);
      if (place.paragraph === op.paragraph && place.at > op.at) {
        return { paragraph: op.id, at: place.at - op.at };
      }
      return place;
    }
    case 'joinParagraphs': {
      const next = order[order.indexOf(op.paragraph) + 1];
      if (next === undefined) return place;
      const length = lengthIn(outline, op.paragraph);
      lengths.set(op.paragraph, length + lengthIn(outline, next));
      order.splice(order.indexOf(next), 1);
      return place.paragraph === next ? { paragraph: op.paragraph, at: length + place.at } : place;
    }
    case 'insertParagraphs': {
      const at = op.after === undefined ? 0 : order.indexOf(op.after) + 1;
      order.splice(at, 0, ...op.paragraphs.map((p) => p.id));
      for (const p of op.paragraphs) lengths.set(p.id, lengthOf(p));
      return place;
    }
    case 'removeParagraphs': {
      const gone = new Set(op.paragraphs);
      const i = order.indexOf(place.paragraph);
      const left = order.filter((id) => !gone.has(id));
      let moved = place;
      if (gone.has(place.paragraph)) {
        // To the start of the next paragraph left, or the end of the one before.
        const after = order.slice(i + 1).find((id) => !gone.has(id));
        const before = order
          .slice(0, i)
          .toReversed()
          .find((id) => !gone.has(id));
        moved =
          after !== undefined
            ? { paragraph: after, at: 0 }
            : { paragraph: before ?? '', at: before === undefined ? 0 : lengthIn(outline, before) };
      }
      order.splice(0, order.length, ...left);
      return moved;
    }
    case 'setDoc': {
      order.splice(0, order.length, ...op.paragraphs.map((p) => p.id));
      lengths.clear();
      for (const p of op.paragraphs) lengths.set(p.id, lengthOf(p));
      if (lengths.has(place.paragraph)) {
        return { ...place, at: Math.min(place.at, lengthIn(outline, place.paragraph)) };
      }
      return { paragraph: order[0] ?? '', at: 0 };
    }
    default:
      return place;
  }
}

/** The selection moved past others' changes, made on the document as `index` has it. */
export function moveSelection(
  index: DocIndex,
  sheet: string,
  selection: DocSelection,
  ops: readonly Op[],
): DocSelection {
  const outline = outlineOf(index);
  const twin = outlineOf(index);
  let { anchor, focus } = selection;
  for (const op of ops) {
    anchor = moveOne(outline, anchor, op, sheet);
    focus = moveOne(twin, focus, op, sheet);
  }
  return { anchor, focus };
}

/** A place moved past others' changes. */
export function movePlace(index: DocIndex, sheet: string, place: Place, ops: readonly Op[]): Place {
  return moveSelection(index, sheet, { anchor: place, focus: place }, ops).focus;
}
