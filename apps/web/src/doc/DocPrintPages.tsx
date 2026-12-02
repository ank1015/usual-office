import type { DocPage } from '@usual-office/core';
import type { DocTableStyle } from '@usual-office/core';
import { TableBlock } from './table/TableBlock.tsx';
import { tablePages } from './table/pagination.ts';
import { type ReactNode, useMemo } from 'react';
import { createPortal } from 'react-dom';

import { pageStyles } from './DocPages.tsx';
import { cellLayoutKey, type CellValues } from './insert/cellValues.ts';
import { type DocIndex, type Styles, styleOf } from './model.ts';
import { type PageLayout, Piece, piecesOf } from './Piece.tsx';

/** Paper uses the editor's page breaks and text styles, at their actual size. */
export function DocPrintPages({
  index,
  tableStyles,
  styles,
  layout,
  page,
  cellValues,
}: {
  index: DocIndex;
  tableStyles: DocTableStyle[];
  styles: Styles;
  layout: PageLayout;
  page: DocPage;
  cellValues: CellValues;
}) {
  const pages = useMemo(() => {
    const byPage: ReactNode[][] = Array.from({ length: layout.pages }, () => []);
    for (const block of index.doc.blocks) {
      if (block.kind === 'toc') continue;
      if (block.kind === 'table') {
        const grid = index.tables.get(block.id);
        if (!grid) continue;
        const look = tableStyles.find((s) => s.name === (block.style ?? 'Table Grid'));
        for (const part of tablePages(block, layout.pieces))
          byPage[part.page]?.push(
            <TableBlock
              key={block.id}
              grid={grid}
              cellValues={cellValues}
              part={part}
              styles={styles}
              look={look}
              print
            />,
          );
        continue;
      }
      const paragraph = index.paragraph(block.id) ?? block;
      const style = styleOf(styles, paragraph);
      const json = JSON.stringify(paragraph) + cellLayoutKey(paragraph, cellValues);
      for (const piece of piecesOf(paragraph, layout, json)) {
        byPage[piece.page]?.push(
          <Piece
            key={`${paragraph.id}:${piece.from}`}
            paragraph={paragraph}
            json={json}
            style={style}
            from={piece.from}
            to={piece.to}
            first={piece.first}
            last={piece.last}
            margin={0}
            cellValues={cellValues}
          />,
        );
      }
    }
    return byPage;
  }, [index, styles, layout, tableStyles, cellValues]);

  return createPortal(
    <section
      className="print-root doc-print"
      aria-label="Printable document"
      style={pageStyles(page)}
    >
      <style>{`@page usual-document { size: ${page.width}pt ${page.height}pt; margin: 0; }`}</style>
      {pages.map((pieces, i) => (
        <div key={i} className="doc-print-page" role="group" aria-label={`Page ${i + 1}`}>
          <div className="doc-text">{pieces}</div>
        </div>
      ))}
    </section>,
    document.body,
  );
}
