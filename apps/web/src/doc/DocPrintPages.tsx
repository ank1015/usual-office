import type { DocPage } from '@usual-office/core';
import { type ReactNode, useMemo } from 'react';
import { createPortal } from 'react-dom';

import { pageStyles } from './DocPages.tsx';
import { type DocIndex, type Styles, styleOf } from './model.ts';
import { type PageLayout, Piece, piecesOf } from './Piece.tsx';

/** Paper uses the editor's page breaks and text styles, at their actual size. */
export function DocPrintPages({
  index,
  styles,
  layout,
  page,
}: {
  index: DocIndex;
  styles: Styles;
  layout: PageLayout;
  page: DocPage;
}) {
  const pages = useMemo(() => {
    const byPage: ReactNode[][] = Array.from({ length: layout.pages }, () => []);
    for (const paragraph of index.paragraphs) {
      const style = styleOf(styles, paragraph);
      const json = JSON.stringify(paragraph);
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
  }, [index, styles, layout]);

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
