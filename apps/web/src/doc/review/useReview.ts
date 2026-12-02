import { selectionAfterReview } from './anchors.ts';
import type { Op } from '@usual-office/core';
import { useMemo } from 'react';
import { useEditor } from '../../sheet/editor.tsx';
import { threadsOf } from '../../sheet/comments/threads.ts';
import { NO_DOC, useDocView } from '../docState.ts';
import { allParagraphs } from '../parts/indexes.ts';
import { revisions, docThreads, selectedRange } from './ranges.ts';

export function useReview() {
  const editor = useEditor();
  const view = useDocView();
  const body = view.body ?? NO_DOC;
  const index = useMemo(() => allParagraphs(body), [body]);
  const changes = useMemo(() => revisions(index), [index]);
  const all = threadsOf(editor);
  const threads = useMemo(() => docThreads(all, index), [all, index]);
  const current = selectedRange(index, changes, view.selection);
  const thread =
    threads.find((t) => t.id === view.activeThread) ??
    selectedRange(index, threads, view.selection);
  const viewing = view.mode === 'Viewing';
  function decide(accept: boolean, ids?: string[]) {
    if (viewing) return;
    const op: Op = {
      type: accept ? 'acceptSuggestions' : 'rejectSuggestions',
      sheet: editor.sheet,
      ...(ids && { ids }),
    };
    const moved =
      view.selection && selectionAfterReview(editor.workbook, editor.sheet, view.selection, [op]);
    if (editor.apply(op) && moved) view.finder?.select(moved);
    editor.focusGrid();
  }
  return { editor, view, index, changes, threads, current, thread, viewing, decide };
}
