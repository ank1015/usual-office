// The matches of what is found, highlighted in the text while the Find pane or the Find and
// Replace dialog is open (DOCS-FIND-002), the one selected more strongly. Drawn with the
// browser's custom highlights (`::highlight`, `doc.css`), which colour ranges of the text
// without changing the DOM the browser edits; where the browser has none, nothing is drawn.

import { type RefObject, useLayoutEffect, useMemo } from 'react';

import { rangeOf, piecesById } from './dom.ts';
import { useDocView } from './docState.ts';
import { findAll, matchAt } from './find.ts';
import { useFind } from './findState.ts';
import type { DocIndex } from './model.ts';

export const FOUND = 'doc-found';
export const FOUND_CURRENT = 'doc-found-current';

/** Past it, each drawing would take too long: only the first ones are highlighted. */
const MOST = 2000;

export function FindMarks({
  root,
  index,
  layout,
}: {
  root: RefObject<HTMLDivElement | null>;
  index: DocIndex;
  /** Where the text is moves as it is laid out: each layout draws them again. */
  layout: unknown;
}) {
  const find = useFind();
  const { selection } = useDocView();
  const shown = (find.pane && find.tab === 'Results') || find.dialog;
  const { query, matchCase, wholeWord } = find;
  const matches = useMemo(
    () => (shown ? findAll(index, query, { matchCase, wholeWord }) : []),
    [shown, index, query, matchCase, wholeWord],
  );

  useLayoutEffect(() => {
    const element = root.current;
    const highlights = globalThis.CSS?.highlights;
    if (element === null || highlights === undefined || layout === undefined) return;
    const pieces = piecesById(element);
    const current = selection === undefined ? -1 : matchAt(index, matches, selection);
    const all = new Highlight();
    const chosen = new Highlight();
    matches.slice(0, MOST).forEach((m, i) => {
      const range = rangeOf(
        pieces,
        { paragraph: m.paragraph, at: m.from },
        { paragraph: m.paragraph, at: m.to },
      );
      if (range !== undefined) (i === current ? chosen : all).add(range);
    });
    highlights.set(FOUND, all);
    highlights.set(FOUND_CURRENT, chosen);
    return () => {
      highlights.delete(FOUND);
      highlights.delete(FOUND_CURRENT);
    };
  }, [root, index, matches, selection, layout]);

  return null;
}
