// A document's text, edited as in Word (decision 0029, DOCS-EDIT): its paragraphs drawn over
// its pages (`DocPages.tsx`) in one element the browser edits (`contenteditable`), each in
// pieces, one a page (`layout.ts`), its runs as spans (`Piece.tsx`). Nothing typed changes the
// DOM itself: each thing done is caught before the browser does it and made operations, applied
// through the editor's `apply`, one change each (`controller.ts`), and the paragraphs it
// changed are drawn again. What a keyboard in another language composes is the exception: the
// browser draws it as it is composed, and it is put in the document when it is done.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useEditor } from '../sheet/editor.tsx';
import { DocController, readDoc } from './controller.ts';
import { setDocView, setZoom, useDocView, zoomOf } from './docState.ts';
import { TableBlock } from './table/TableBlock.tsx';
import { tablePages } from './table/pagination.ts';
import { DocPages } from './DocPages.tsx';
import { DocRuler } from './DocRuler.tsx';
import { DocPrintPages } from './DocPrintPages.tsx';
import { ImmersiveReader } from './ImmersiveReader.tsx';
import { cellLayoutKey, readCellValues } from './insert/cellValues.ts';
import { collapsed, DocIndex, shownParagraph, styleOf, stylesByName } from './model.ts';
import { FindMarks } from './FindMarks.tsx';
import { PeerMarks } from './PeerMarks.tsx';
import { PAGE_GAP, pixels } from './pages.ts';
import { PictureEditing } from './picture/Picture.tsx';
import { fitZoom } from './zoom.ts';
import { type PageLayout, Piece, piecesOf } from './Piece.tsx';

const NOT_LAID_OUT: PageLayout = { pieces: new Map(), pages: 1, splitParagraphs: new Map() };

export function DocEditor() {
  const editor = useEditor();
  const { workbook, sheet, version, onTravel, onReceive, keyboard } = editor;
  const view = useDocView();
  const zoom = zoomOf(view, sheet);
  const scale = zoom / 100;
  const canvas = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);

  const [layout, setLayout] = useState(NOT_LAID_OUT);
  const [frozen, setFrozen] = useState<DocIndex | undefined>(undefined);
  // How many times each paragraph was drawn again from scratch (its pieces' `key`).
  const [redrawn, setRedrawn] = useState<ReadonlyMap<string, number>>(new Map());
  const [layoutRefresh, setLayoutRefresh] = useState(0);
  const [control] = useState(
    () =>
      new DocController({
        setLayout,
        setFrozen,
        redraw: (id) => setRedrawn((old) => new Map(old).set(id, (old.get(id) ?? 0) + 1)),
        refresh: () => setLayoutRefresh((n) => n + 1),
      }),
  );

  const liveIndex = useMemo(() => {
    const doc = version >= 0 ? readDoc({ workbook, sheet }) : undefined;
    return doc === undefined ? undefined : new DocIndex(doc);
  }, [workbook, sheet, version]);
  // Only the drawing freezes. Peer changes still rebase the composing selection on live text.
  const index = frozen ?? liveIndex;
  const doc = index?.doc;
  const cellValues = useMemo(
    () => readCellValues(workbook, sheet, index?.paragraphs ?? []),
    [workbook, sheet, index],
  );
  const styleList = useMemo(() => workbook.docStyles(), [workbook]);
  const tableStyles = useMemo(() => workbook.docTableStyles(), [workbook]);
  const styles = useMemo(() => stylesByName(styleList), [styleList]);

  useLayoutEffect(() => {
    control.update({ editor, liveIndex, styles, page: doc?.page });
  });
  useLayoutEffect(() => control.attach(root.current, content.current), [control]);
  useLayoutEffect(() => control.takeKeyboard(keyboard), [control, keyboard]);
  useLayoutEffect(() => control.open(sheet), [control, sheet]);
  useLayoutEffect(() => {
    setDocView({
      actions: control.actions,
      finder: control.finder,
      pickPicture: control.pickPicture,
      index,
      styles: styleList,
    });
  }, [control, index, styleList]);
  const paperWidth = doc?.page.width;
  const paperHeight = doc?.page.height;
  useLayoutEffect(() => {
    setDocView({
      fit: (axis) => {
        const viewport = canvas.current;
        if (viewport === null || paperWidth === undefined || paperHeight === undefined) return;
        const ruler = viewport.querySelector('.doc-ruler-bar');
        const height = viewport.clientHeight - (ruler?.getBoundingClientRect().height ?? 0);
        const width = fitZoom(viewport.clientWidth - 2, pixels(paperWidth));
        const onePage = fitZoom(height - 2, pixels(paperHeight) + PAGE_GAP * 2);
        setZoom(sheet, axis === 'width' ? width : Math.min(onePage, width));
      },
    });
  }, [paperWidth, paperHeight, sheet]);
  useEffect(() => onTravel(control.travelled), [control, onTravel]);
  useEffect(() => onReceive(control.received), [control, onReceive]);

  // The pages laid out after each drawing (DOCS-PAGE-002), until they settle.
  useLayoutEffect(
    () => control.layOut({ index, styles, scale, layout, layoutRefresh, redrawn, cellValues }),
    [control, index, styles, scale, layout, layoutRefresh, redrawn, cellValues],
  );
  const selected = view.sheet === sheet ? view.selection : undefined;
  useLayoutEffect(
    () => control.afterDrawing(selected, layout, index),
    [control, selected, layout, index],
  );

  if (doc === undefined || index === undefined) return null;
  const pieces = doc.blocks.flatMap((block) => {
    if (block.kind === 'toc') return [];
    if (block.kind === 'table') {
      const grid = index.tables.get(block.id);
      if (!grid) return [];
      const look = tableStyles.find((s) => s.name === (block.style ?? 'Table Grid'));
      return tablePages(block, layout.pieces).map((part) => (
        <TableBlock
          key={block.id + ':' + part.start}
          grid={grid}
          cellValues={cellValues}
          part={part}
          look={look}
          styles={styles}
          redrawn={redrawn}
          selected={selected}
        />
      ));
    }
    const paragraph = index.paragraph(block.id) ?? block;
    const style = styleOf(styles, paragraph);
    const cellKey = cellLayoutKey(paragraph, cellValues);
    const json = JSON.stringify(paragraph) + cellKey;
    const cellCaret =
      cellKey !== '' && selected?.focus.paragraph === paragraph.id && collapsed(selected)
        ? selected.focus.at
        : undefined;
    const again = redrawn.get(paragraph.id) ?? 0;
    return piecesOf(paragraph, layout, json).map((piece) => (
      <Piece
        key={`${paragraph.id}:${piece.first ? 0 : piece.from}:${again}`}
        paragraph={paragraph}
        json={json}
        style={style}
        from={piece.from}
        to={piece.to}
        first={piece.first}
        last={piece.last}
        margin={piece.margin}
        cellValues={cellValues}
        cellCaret={cellCaret}
      />
    ));
  });

  const active = index.paragraph(selected?.focus.paragraph ?? '');
  const indents =
    active === undefined ? undefined : shownParagraph(styleOf(styles, active), active);
  return (
    <>
      <DocPages
        pages={layout.pages}
        zoom={zoom}
        page={doc.page}
        contentRef={content}
        canvasRef={canvas}
        ruler={
          view.ruler && indents !== undefined ? (
            <DocRuler
              page={doc.page}
              scale={scale}
              indents={indents}
              onIndent={control.rulerIndent}
            />
          ) : null
        }
      >
        <div
          ref={root}
          className="doc-text"
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="Document"
          spellCheck
        >
          <PictureEditing value={control.pictureEditing}>{pieces}</PictureEditing>
        </div>
        <PeerMarks root={root} index={index} layout={layout} scale={scale} />
        <FindMarks root={root} index={index} layout={layout} />
      </DocPages>
      <DocPrintPages
        tableStyles={tableStyles}
        index={index}
        styles={styles}
        layout={layout}
        page={doc.page}
        cellValues={cellValues}
      />
      {view.reader ? (
        <ImmersiveReader
          index={index}
          styles={styles}
          close={() => {
            setDocView({ reader: false });
            control.focusText();
          }}
        />
      ) : null}
    </>
  );
}
