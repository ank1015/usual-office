import type { DocTable, Paragraph } from '@usual-office/core';
import type { DocIndex } from '../model.ts';
import type { MeasuredParagraph } from '../layout.ts';
import type { PieceAt, Pieces } from '../Piece.tsx';

export function headerCount(table: DocTable) {
  const first = table.rows.findIndex((r) => !r.header);
  return first < 0 ? table.rows.length : first;
}

/** Measure actual table rows once, ignoring the copies at the top of later pages. */
export function measureFlow(
  index: DocIndex,
  root: HTMLElement,
  scale: number,
  measure: (p: Paragraph) => MeasuredParagraph,
) {
  if (!index.tables.size) return index.paragraphs.map(measure);
  const heights = new Map<string, number>();
  for (const row of root.querySelectorAll<HTMLElement>('tr[data-doc-row]')) {
    const id = row.dataset['docRow'];
    if (id !== undefined) heights.set(id, row.getBoundingClientRect().height / scale);
  }
  return index.doc.blocks.flatMap((block): MeasuredParagraph[] => {
    if (block.kind === 'paragraph') return [measure(block)];
    if (block.kind !== 'table') return [];
    const heads = headerCount(block);
    const headerHeight = block.rows
      .slice(0, heads)
      .reduce((h, r) => h + (heights.get(r.id) ?? 0), 0);
    return block.rows.map((row, i) => ({
      id: row.id,
      before: 0,
      after: 0,
      lines: [heights.get(row.id) ?? 0],
      headerHeight: i >= heads ? headerHeight : 0,
    }));
  });
}

export function locateCellParagraphs(index: DocIndex, pieces: Map<string, PieceAt[]>) {
  for (const { table } of index.tables.values()) {
    for (const row of table.rows) {
      const page = pieces.get(row.id)?.[0]?.page ?? 0;
      for (const cell of row.cells)
        for (const p of cell.paragraphs) pieces.set(p.id, [{ page, margin: 0, from: 0 }]);
    }
  }
}

export function tablePages(table: DocTable, pieces: Pieces) {
  const groups: { page: number; start: number; end: number; margin: number; repeat: boolean }[] =
    [];
  for (const [i, row] of table.rows.entries()) {
    const at = pieces.get(row.id)?.[0];
    const page = at?.page ?? groups.at(-1)?.page ?? 0;
    const last = groups.at(-1);
    if (last?.page === page) last.end = i + 1;
    else groups.push({ page, start: i, end: i + 1, margin: at?.margin ?? 0, repeat: !!at?.repeat });
  }
  return groups;
}
