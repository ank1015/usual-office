// A document's pages as Word shows them (DOCS-PAGE-001): white pages of its page size, a thin
// grey border round each, one under the other 16 pixels apart, centred on the editor's grey,
// which scrolls. Zoom scales the pages and what is on them (CSS `zoom`, so that what is laid
// out on them is laid out at 100% and measured as shown).
//
// The content is drawn over the pages, from the first page's top left, in pixels at 100%:
// where each page and its margins are is `pages.ts`, and the margins are given to it as CSS
// variables (`--doc-margin-top`…).

import './doc.css';

import type { DocPage } from '@usual-office/core';
import type { CSSProperties, ReactNode, Ref } from 'react';

import { LETTER, pixels } from './pages.ts';

export function DocPages({
  pages,
  zoom,
  page = LETTER,
  contentRef,
  canvasRef,
  ruler,
  children,
}: {
  pages: number;
  /** In percent. */
  zoom: number;
  page?: DocPage | undefined;
  /** What is drawn over the pages, for its editor to find where things are. */
  contentRef?: Ref<HTMLDivElement> | undefined;
  canvasRef?: Ref<HTMLDivElement> | undefined;
  ruler?: ReactNode;
  children?: ReactNode;
}) {
  const style = { ...pageStyles(page), zoom: zoom / 100 };
  return (
    <div ref={canvasRef} className="doc-canvas" role="region" aria-label="Document pages">
      {ruler}
      <div className="doc-page-inset">
        <div className="doc-pages" style={style}>
          {Array.from({ length: Math.max(1, pages) }, (_, i) => (
            <div key={i} className="doc-page" aria-hidden="true" />
          ))}
          <div ref={contentRef} className="doc-content">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

export function pageStyles(page: DocPage): CSSProperties {
  const { margins, border } = page;
  return {
    '--doc-page-color': page.color,
    '--doc-page-border-offset': border === undefined ? undefined : `${pixels(border.offset)}px`,
    '--doc-page-border-width': border === undefined ? undefined : `${pixels(border.width)}px`,
    '--doc-page-border-color': border?.color,
    '--doc-page-border-style': border?.style === 'single' ? 'solid' : border?.style,
    '--doc-page-width': `${pixels(page.width)}px`,
    '--doc-page-height': `${pixels(page.height)}px`,
    '--doc-margin-top': `${pixels(margins.top)}px`,
    '--doc-margin-right': `${pixels(margins.right)}px`,
    '--doc-margin-bottom': `${pixels(margins.bottom)}px`,
    '--doc-margin-left': `${pixels(margins.left)}px`,
  } as CSSProperties;
}
