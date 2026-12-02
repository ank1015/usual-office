// Text running on from page to page (DOCS-PAGE-002), from where the browser put each line. The
// paragraphs are laid out one under the other as one column, the width of a page's text; each
// line's height is measured, and this says where each page's text starts: a line that does not
// fit under the page's last goes to the top of the next page's text, and the paragraph's text
// from it is drawn there, a piece of its own pushed down to it. Lines are never cut; a line
// taller than a page's text stays on its page.

import { FootnoteLayout, type MeasuredNote } from './parts/footnoteLayout.ts';

/** A paragraph as laid out: its space before and after, and each line's height, in pixels. */
export type MeasuredParagraph = {
  id: string;
  before: number;
  /** Space occupied by a table’s heading rows when this row starts a new page. */
  headerHeight?: number;
  /** Rows joined by a merged cell or heading should move together if they fit. */
  keepHeight?: number;
  keepNotes?: MeasuredNote[];
  after: number;
  lines: readonly number[];
  pageBreakBefore?: boolean | undefined;
  footnotes?: ReadonlyMap<number, MeasuredNote[]>;
};

/**
 * A piece of a paragraph on one page: from its line `line` (0 for its start), pushed down by
 * `margin` pixels from where it would be, onto page `page` (from 0).
 */
export type Piece = {
  line: number;
  margin: number;
  page: number;
  repeat?: boolean;
  noteTop?: number;
};

export type Layout = {
  /** Each paragraph's pieces, its first from line 0. */
  pieces: ReadonlyMap<string, readonly Piece[]>;
  pages: number;
};

/** Less than a pixel's difference is the same layout: what rounding makes. */
const SLACK = 0.5;

/**
 * Where each paragraph's pieces go: `height` is a page's text's, `stride` from one page's top
 * to the next's (its height and the gap between).
 */
export function paginate(
  paragraphs: readonly MeasuredParagraph[],
  height: number,
  stride: number,
): Layout {
  const pieces = new Map<string, Piece[]>();
  let page = 0;
  // Where the next thing goes, from the first page's text's top.
  let y = 0;
  const pageTop = () => page * stride;
  const notes = new FootnoteLayout(height);
  for (const paragraph of paragraphs) {
    const mine: Piece[] = [];
    for (const [i, line] of paragraph.lines.entries()) {
      const attached = paragraph.footnotes?.get(i);
      const occupied = line + (i === 0 ? paragraph.before : 0);
      const previous = y;
      const previousPage = page;
      const header = i === 0 ? (paragraph.headerHeight ?? 0) : 0;
      const keep = i === 0 ? (paragraph.keepHeight ?? line) : line;
      const together = keep + header <= height + SLACK;
      const needed = together ? occupied + keep - line : occupied;
      const neededNotes = together ? (paragraph.keepNotes ?? attached) : attached;
      const explicit = i === 0 && paragraph.pageBreakBefore && pieces.size > 0;
      if (explicit) {
        page++;
        y = pageTop();
      }
      let repeat = false;
      while (true) {
        repeat = page !== previousPage && header > 0 && header + line <= height + SLACK;
        const bottom = y - pageTop() + needed + (repeat ? header : 0);
        if (
          notes.fits(page, bottom, neededNotes) ||
          (y <= pageTop() + SLACK && !notes.reserved(page))
        )
          break;
        page++;
        y = pageTop();
      }
      if (i === 0 || page !== previousPage)
        mine.push({ line: i, page, margin: y - previous, ...(repeat && { repeat }) });
      if (repeat) y += header;
      y += occupied;
      notes.add(page, y - pageTop(), attached);
    }
    y += paragraph.after;
    pieces.set(paragraph.id, mine);
  }
  notes.appendPieces(pieces, stride);
  return { pieces, pages: Math.max(page + 1, notes.pages) };
}

/** Whether two layouts put every piece in the same place, to a pixel's rounding. */
export function sameLayout(a: Layout, b: Layout): boolean {
  if (a.pages !== b.pages || a.pieces.size !== b.pieces.size) return false;
  for (const [id, mine] of a.pieces) {
    const theirs = b.pieces.get(id);
    if (theirs === undefined || theirs.length !== mine.length) return false;
    for (const [i, piece] of mine.entries()) {
      const other = theirs[i];
      if (
        other === undefined ||
        other.line !== piece.line ||
        other.page !== piece.page ||
        other.repeat !== piece.repeat ||
        Math.abs((other.noteTop ?? 0) - (piece.noteTop ?? 0)) > SLACK ||
        Math.abs(other.margin - piece.margin) > SLACK
      ) {
        return false;
      }
    }
  }
  return true;
}
