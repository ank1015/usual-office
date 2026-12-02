// A document's tab, as the editor shows a tab of its kind (`sheet/kinds.tsx`): its ribbon, its
// text on its pages, and its status bar, each reading the document as its editor last drew it
// (`docState.ts`).

import './doc.css';

import type { ParagraphList } from '@usual-office/core';
import { useMemo } from 'react';

import { useEditor } from '../sheet/editor.tsx';
import { copied, fragmentText } from './clipboard.ts';
import { DocEditor } from './DocEditor.tsx';
import { DocRibbon } from './DocRibbon.tsx';
import { setZoom, useDocView, zoomOf } from './docState.ts';
import { DocStatus } from './DocStatus.tsx';
import { selectionMarks, selectionParagraphs } from './edits.ts';
import { collapsed, samePlace, stylesByName, textOf } from './model.ts';
import type { DocRibbonActions, DocRibbonState, ListState } from './ribbonState.ts';
import { countWords } from './words.ts';

/** The styles the gallery shows, in its order (DOCS-STYLE-001). */
const GALLERY = [
  'Normal',
  'No Spacing',
  'Heading 1',
  'Heading 2',
  'Heading 3',
  'Title',
  'Subtitle',
  'Quote',
];

const nothing = () => undefined;
const NO_ACTIONS: DocRibbonActions = {
  undo: nothing,
  redo: nothing,
  paste: nothing,
  cut: nothing,
  copy: nothing,
  setFont: nothing,
  setSize: nothing,
  stepSize: nothing,
  clearFormatting: nothing,
  toggleMark: nothing,
  toggleScript: nothing,
  setHighlight: nothing,
  setColor: nothing,
  toggleBullets: nothing,
  setBullet: nothing,
  toggleNumbering: nothing,
  setNumbering: nothing,
  indent: nothing,
  setAlign: nothing,
  setLineSpacing: nothing,
  spaceBefore: nothing,
  spaceAfter: nothing,
  setStyle: nothing,
};

function withoutLevel(list: ParagraphList): ListState {
  const { level: _, ...rest } = list;
  return rest;
}

export function DocTabRibbon() {
  const editor = useEditor();
  const view = useDocView();
  const { index, selection, pending } = view;
  const styles = useMemo(() => stylesByName(view.styles), [view.styles]);
  const gallery = useMemo(
    () => GALLERY.flatMap((name) => view.styles.filter((s) => s.name === name)),
    [view.styles],
  );
  const state: DocRibbonState = useMemo(() => {
    const at = selection;
    const ready =
      index !== undefined &&
      at !== undefined &&
      index.has(at.focus.paragraph) &&
      index.has(at.anchor.paragraph);
    const chosen =
      ready && pending !== undefined && samePlace(pending.place, at.focus)
        ? pending.marks
        : undefined;
    const marks = ready ? selectionMarks(index, styles, at, chosen) : undefined;
    const paragraphs = ready ? selectionParagraphs(index, styles, at) : undefined;
    const list = paragraphs?.list;
    return {
      canUndo: editor.canUndo,
      canRedo: editor.canRedo,
      canCopy: ready && !collapsed(at),
      font: marks?.font,
      size: marks?.size,
      bold: marks?.bold,
      italic: marks?.italic,
      underline: marks?.underline,
      strike: marks?.strike,
      script: marks?.script,
      align: paragraphs?.align,
      list: list === undefined || list === null ? list : withoutLevel(list),
      style: paragraphs?.style,
      lineSpacing: paragraphs?.lineSpacing,
      spaceBefore: paragraphs?.spaceBefore,
      spaceAfter: paragraphs?.spaceAfter,
      styles: gallery,
    };
  }, [editor.canUndo, editor.canRedo, index, selection, pending, styles, gallery]);
  return <DocRibbon state={state} actions={view.actions ?? NO_ACTIONS} />;
}

export function DocTabBody() {
  const editor = useEditor();
  // Each document starts afresh as it is opened, as a sheet's grid does.
  return <DocEditor key={`${editor.sheet}:${editor.opening}`} />;
}

export function DocTabStatus() {
  const { sheet } = useEditor();
  const view = useDocView();
  const { index, selection } = view;
  const words = useMemo(
    () => (index === undefined ? 0 : countWords(index.paragraphs.map(textOf).join('\n'))),
    [index],
  );
  const selected = useMemo(() => {
    if (index === undefined || selection === undefined || collapsed(selection)) return undefined;
    if (!index.has(selection.anchor.paragraph) || !index.has(selection.focus.paragraph))
      return undefined;
    return countWords(fragmentText(copied(index, selection)));
  }, [index, selection]);
  return (
    <DocStatus
      page={Math.min(view.page, view.pages)}
      pages={view.pages}
      words={words}
      selectedWords={selected}
      zoom={zoomOf(view, sheet)}
      onZoom={(percent) => setZoom(sheet, percent)}
    />
  );
}
