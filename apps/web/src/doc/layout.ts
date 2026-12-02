// Text running on from page to page (DOCS-PAGE-002), from where the browser put each line. The
// paragraphs are laid out one under the other as one column, the width of a page's text; each
// line's height is measured, and this says where each page's text starts: a line that does not
// fit under the page's last goes to the top of the next page's text, and the paragraph's text
// from it is drawn there, a piece of its own pushed down to it. Lines are never cut; a line
// taller than a page's text stays on its page.

/** A paragraph as laid out: its space before and after, and each line's height, in pixels. */
export type MeasuredParagraph = {
  id: string;
  before: number;
  /** Space occupied by a table’s heading rows when this row starts a new page. */
  headerHeight?: number;
  /** Rows joined by a merged cell or heading should move together if they fit. */
  keepHeight?: number;
  after: number;
  lines: readonly number[];
  pageBreakBefore?: boolean | undefined;
};

/**
 * A piece of a paragraph on one page: from its line `line` (0 for its start), pushed down by
 * `margin` pixels from where it would be, onto page `page` (from 0).
 */
export type Piece = { line: number; margin: number; page: number; repeat?: boolean };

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
  const fits = (bottom: number) => bottom <= pageTop() + height + SLACK;
  for (const paragraph of paragraphs) {
    const mine: Piece[] = [];
    const first = paragraph.lines[0] ?? 0;
    // An explicit break already before the first paragraph has no preceding page to end.
    const breaks = paragraph.pageBreakBefore === true && pieces.size > 0;
    // A paragraph whose first line does not fit goes to the next page whole, its space before
    // with it, unless it is the page's first; rows a merged cell joins go together if they fit.
    const keep = paragraph.keepHeight ?? first;
    const needed = keep + (paragraph.headerHeight ?? 0) <= height + SLACK ? keep : first;
    const overflows = !fits(y + paragraph.before + needed) && y > pageTop() + SLACK;
    if (breaks || overflows) {
      page += 1;
      const header = paragraph.headerHeight ?? 0;
      const repeat = header > 0 && header + first <= height + SLACK;
      mine.push({ line: 0, margin: pageTop() - y, page, ...(repeat && { repeat }) });
      y = pageTop() + (repeat ? header : 0);
    } else {
      mine.push({ line: 0, margin: 0, page });
    }
    y += paragraph.before;
    for (const [i, line] of paragraph.lines.entries()) {
      if (i > 0 && !fits(y + line) && y > pageTop() + SLACK) {
        page += 1;
        mine.push({ line: i, margin: pageTop() - y, page });
        y = pageTop();
      }
      y += line;
    }
    y += paragraph.after;
    pieces.set(paragraph.id, mine);
  }
  return { pieces, pages: page + 1 };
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
        Math.abs(other.margin - piece.margin) > SLACK
      ) {
        return false;
      }
    }
  }
  return true;
}
