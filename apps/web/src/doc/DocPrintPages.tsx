import type { DocPage } from '@usual-office/core';
import type { DocTableStyle } from '@usual-office/core';
import { TableBlock } from './table/TableBlock.tsx';
import { tablePages } from './table/pagination.ts';
import { type ReactNode, useMemo } from 'react';
import { createPortal } from 'react-dom';

import { pageStyles } from './DocPages.tsx';
import { type DocIndex, type Styles, styleOf } from './model.ts';
import { type PageLayout, Piece, piecesOf } from './Piece.tsx';

/** Paper uses the editor's page breaks and text styles, at their actual size. */
export function DocPrintPages({
  index,
  tableStyles,
  styles,
  layout,
  page,
}: {
  index: DocIndex;
  tableStyles: DocTableStyle[];
  styles: Styles;
  layout: PageLayout;
  page: DocPage;
}) {
  const pages = useMemo(() => {
    const byPage: ReactNode[][] = Array.from({ length: layout.pages }, () => []);
    for (const paragraph of index.doc.blocks) {
      if (paragraph.kind === 'toc') continue;
      if (paragraph.kind === 'table') {
        const grid = index.tables.get(paragraph.id);
        if (!grid) continue;
        const look = tableStyles.find((s) => s.name === (paragraph.style ?? 'Table Grid'));
        for (const part of tablePages(paragraph, layout.pieces))
          byPage[part.page]?.push(
            <TableBlock
              key={paragraph.id}
              grid={grid}
              part={part}
              styles={styles}
              look={look}
              print
            />,
          );
        continue;
      }
      const style = styleOf(styles, paragraph);
      const json = JSON.stringify(index.paragraph(paragraph.id) ?? paragraph);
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
          />,
        );
      }
    }
    return byPage;
  }, [index, styles, layout, tableStyles]);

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
