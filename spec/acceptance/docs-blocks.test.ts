// Phase 3 documents through the same engine boundary as the editor.
import { expect, test } from 'vitest';

import { Workbook } from '../../packages/core/src/index.ts';

test('[DOCS-BLOCK-001] a new document has a paragraph block and empty parts', () => {
  using book = Workbook.create();
  book.apply({ type: 'addTab', id: 'memo', name: 'Memo', kind: 'doc' });
  expect(book.doc('memo')).toMatchObject({
    blocks: [{ kind: 'paragraph', id: 'p1', style: 'Normal', runs: [] }],
    header: [],
    footer: [],
    notes: [],
  });
});

const p = (id: string) => ({ id, style: 'Normal', runs: [{ text: id }] });

test('[DOCS-BLOCK-002] edits find paragraphs in each part and stay in their list', () => {
  using book = Workbook.fromDoc('memo', 'Memo', {
    page: { width: 612, height: 792, margins: { top: 72, right: 72, bottom: 72, left: 72 } },
    blocks: [
      { kind: 'paragraph', ...p('body') },
      {
        kind: 'table',
        id: 'table',
        columns: [100],
        rows: [{ id: 'row', cells: [{ id: 'cell', paragraphs: [p('cell-text')] }] }],
      },
    ],
    header: [p('head')],
    footer: [p('foot')],
    notes: [{ id: 'note', kind: 'end', paragraphs: [p('note-text')] }],
  });
  for (const [container, id] of [
    ['header', 'head'],
    ['footer', 'foot'],
    ['cell', 'cell-text'],
    ['note', 'note-text'],
  ] as const) {
    book.apply({ type: 'insertText', sheet: 'memo', paragraph: id, at: 0, text: '!' });
    book.apply({ type: 'splitParagraph', sheet: 'memo', paragraph: id, at: 1, id: 'other' });
    book.apply({ type: 'joinParagraphs', sheet: 'memo', paragraph: id });
    const before = book.toJson();
    expect(() =>
      book.apply({ type: 'removeParagraphs', sheet: 'memo', paragraphs: [id] }),
    ).toThrow();
    expect(() =>
      book.apply({ type: 'splitParagraph', sheet: 'memo', paragraph: id, at: 1, id: 'body' }),
    ).toThrow();
    expect(() => book.apply({ type: 'joinParagraphs', sheet: 'memo', paragraph: id })).toThrow();
    expect(book.toJson()).toBe(before);
    book.apply({
      type: 'insertParagraphs',
      sheet: 'memo',
      after: { in: container },
      paragraphs: [p('before')],
    });
    book.apply({ type: 'removeParagraphs', sheet: 'memo', paragraphs: ['before'] });
    expect(book.toJson()).toBe(before);
  }
  expect(book.doc('memo').header?.[0]?.runs).toEqual([{ text: '!head' }]);
  using reopened = Workbook.fromJson(book.toJson());
  expect(reopened.doc('memo')).toEqual(book.doc('memo'));
});

test('[DOCS-BLOCK-006] stored paragraph operations replay on the upgraded body', () => {
  using book = Workbook.create();
  book.apply({ type: 'addTab', id: 'memo', name: 'Memo', kind: 'doc' });
  book.apply({ type: 'setDoc', sheet: 'memo', paragraphs: [{ id: 'a', style: 'Title' }] });
  book.apply({
    type: 'insertParagraphs',
    sheet: 'memo',
    after: 'a',
    paragraphs: [{ id: 'b', style: 'Normal' }],
  });
  expect(book.doc('memo').blocks.map((b) => [b.kind, b.id])).toEqual([
    ['paragraph', 'a'],
    ['paragraph', 'b'],
  ]);
  expect(JSON.parse(book.toJson())).toMatchObject({ version: 21 });
});

function memo() {
  const book = Workbook.create();
  book.apply({ type: 'addTab', id: 'memo', name: 'Memo', kind: 'doc' });
  return book;
}

test('[DOCS-OBJECT-001] objects occupy one UTF-16 position and keep their own runs', () => {
  using book = memo();
  const insert = { type: 'insertText', sheet: 'memo', paragraph: 'p1', text: '\uFFFC' } as const;
  expect(() => book.apply({ ...insert, at: 0 })).toThrow();
  for (const at of [0, 1])
    book.apply({ ...insert, at, marks: { object: { kind: 'page' }, bold: true } });
  book.apply({ ...insert, at: 2, text: 'x' });
  const block = book.doc('memo').blocks[0];
  expect(block?.kind === 'paragraph' && block.runs).toEqual([
    { text: '\uFFFC', object: { kind: 'page' }, bold: true },
    { text: '\uFFFC', object: { kind: 'page' }, bold: true },
    { text: 'x', bold: true },
  ]);
  expect(() =>
    book.apply({ ...insert, text: 'xx', at: 0, marks: { object: { kind: 'pages' } } }),
  ).toThrow();
  book.apply({ type: 'setCell', sheet: 'sheet-1', row: 1, col: 1, input: '=1+2' });
  expect(book.docText('memo', 'Sheet1!B2')).toBe('3');
});

test('[DOCS-OBJECT-003] link marks accept web, mail and internal links', () => {
  using book = memo();
  const op = { type: 'insertText', sheet: 'memo', paragraph: 'p1', text: 'x', at: 0 } as const;
  for (const link of ['https://example.com', 'http://example.com', 'mailto:a@example.com', '#p1'])
    book.apply({ ...op, marks: { link } });
  expect(() => book.apply({ ...op, marks: { link: 'javascript:bad' } })).toThrow();
  expect(book.docStyles().find((s) => s.name === 'Hyperlink')).toMatchObject({
    color: '#0563C1',
    underline: true,
  });
});

test('[DOCS-PAGE-101] a break is a clearable paragraph setting', () => {
  using book = memo();
  book.apply({
    type: 'setParagraph',
    sheet: 'memo',
    paragraph: 'p1',
    settings: { pageBreakBefore: true },
  });
  expect(book.doc('memo').blocks[0]).toMatchObject({ pageBreakBefore: true });
});

test('[DOCS-PAGE-102] page setup checks the resulting printable area atomically', () => {
  using book = memo();
  book.apply({
    type: 'setDocPage',
    sheet: 'memo',
    width: 800,
    color: '#AABBCC',
    headerDistance: 40,
  });
  const before = book.toJson();
  expect(() =>
    book.apply({ type: 'setDocPage', sheet: 'memo', width: 100, color: null }),
  ).toThrow();
  expect(book.toJson()).toBe(before);
  expect(book.doc('memo').page).toMatchObject({
    width: 800,
    color: '#AABBCC',
    headerDistance: 40,
    footerDistance: 36,
  });
});

test('[DOCS-BLOCK-003] header and footer styles are single spaced and their parts can be cleared', () => {
  using book = memo();
  for (const part of ['header', 'footer'] as const) {
    const style = part === 'header' ? 'Header' : 'Footer';
    book.apply({
      type: 'setDocPart',
      sheet: 'memo',
      part,
      paragraphs: [{ ...p(part + '1'), style }],
    });
    expect(book.docStyles().find((s) => s.name === style)).toMatchObject({
      size: 11,
      spaceAfter: 0,
      spaceBefore: 0,
      lineSpacing: 1,
    });
    book.apply({ type: 'setDocPart', sheet: 'memo', part, paragraphs: [] });
    expect(book.doc('memo')[part]).toEqual([]);
  }
});
const cell = (id: string) => ({ id, paragraphs: [p('text-' + id)] });
const row = (id: string, ...ids: string[]) => ({ id, cells: ids.map(cell) });
const grid = { id: 'grid', columns: [90, 110], rows: [row('r1', 'a', 'b'), row('r2', 'c', 'd')] };
function tableOf(book: Workbook) {
  const table = book.doc('memo').blocks.find((b) => b.kind === 'table');
  if (!table || table.kind !== 'table') throw new Error('no table');
  return table;
}
test('[DOCS-TABLE-001] table cells cover a rectangle and have editable paragraphs', () => {
  using book = memo();
  expect(book.docTableStyles().map((s) => s.name)).toEqual([
    'Table Grid',
    'Plain Table 1',
    'Grid Table 1 Light',
    'Grid Table 4 - Accent 1',
    'List Table 3 - Accent 1',
  ]);
  const insert = { type: 'insertTable', sheet: 'memo', after: 'p1' } as const;
  expect(() => book.apply({ ...insert, table: { ...grid, rows: [row('r', 'only')] } })).toThrow();
  book.apply({ ...insert, table: grid });
  book.apply({ type: 'insertText', sheet: 'memo', paragraph: 'text-b', at: 0, text: '!' });
  expect(tableOf(book).rows[0]?.cells[1]?.paragraphs[0]?.runs).toEqual([{ text: '!text-b' }]);
  expect(() =>
    book.apply({ ...insert, after: 'text-b', table: { ...grid, id: 'nested' } }),
  ).toThrow();
});

test('[DOCS-TABLE-002] insert and remove bands, set properties, merge and split a rectangle', () => {
  using book = memo();
  const args = { sheet: 'memo', table: 'grid' };
  book.apply({ type: 'insertTable', sheet: 'memo', table: grid });
  book.apply({ type: 'insertTableRows', ...args, at: 1, rows: [row('mid', 'x', 'y')] });
  book.apply({
    type: 'insertTableColumns',
    ...args,
    at: 1,
    widths: [80],
    cells: [[cell('u')], [cell('v')], [cell('w')]],
  });
  book.apply({ type: 'removeTableRows', ...args, rows: ['mid'] });
  book.apply({ type: 'removeTableColumns', ...args, at: 1, count: 1 });
  book.apply({
    type: 'setTable',
    ...args,
    settings: { style: 'Plain Table 1', align: 'center', indent: 4 },
  });
  book.apply({
    type: 'setTableCell',
    sheet: 'memo',
    cell: 'a',
    settings: { shading: '#FFCC00', vAlign: 'top' },
  });
  book.apply({ type: 'mergeTableCells', ...args, from: 'd', to: 'a' });
  const merged = tableOf(book);
  expect(merged.rows[0]?.cells[0]).toMatchObject({
    id: 'a',
    span: 2,
    rowSpan: 2,
    shading: '#FFCC00',
    vAlign: 'top',
  });
  expect(merged.rows[0]?.cells[0]?.paragraphs.map((paragraph) => paragraph.id)).toEqual([
    'text-a',
    'text-b',
    'text-c',
    'text-d',
  ]);
  expect(merged.rows[1]?.cells).toEqual([]);
  book.apply({
    type: 'splitTableCell',
    sheet: 'memo',
    cell: 'a',
    ids: ['b', 'c', 'd'].map((id) => ({ cell: id, paragraph: 'empty-' + id })),
  });
  expect(tableOf(book).rows.map((r) => r.cells.map((c) => c.id))).toEqual([
    ['a', 'b'],
    ['c', 'd'],
  ]);
  const before = book.toJson();
  expect(() => book.apply({ type: 'removeTableRows', ...args, rows: ['r1', 'r2'] })).toThrow();
  expect(() => book.apply({ type: 'removeTableColumns', ...args, at: 0, count: 2 })).toThrow();
  expect(book.toJson()).toBe(before);
});
test('[DOCS-TOC-001] contents follow current headings in body and table reading order', () => {
  using book = memo();
  book.apply({ type: 'insertTable', sheet: 'memo', after: 'p1', table: grid });
  book.apply({ type: 'setParagraph', sheet: 'memo', paragraph: 'text-b', style: 'Heading 2' });
  book.apply({ type: 'setParagraph', sheet: 'memo', paragraph: 'p1', style: 'Heading 1' });
  book.apply({
    type: 'insertParagraphs',
    sheet: 'memo',
    after: null,
    paragraphs: [{ kind: 'toc', id: 'toc' }],
  });
  const entries = () => book.doc('memo').blocks.find((b) => b.kind === 'toc');
  expect(entries()).toMatchObject({
    levels: 3,
    entries: [
      { paragraph: 'p1', level: 1, text: '' },
      { paragraph: 'text-b', level: 2, text: 'text-b' },
    ],
  });
  book.apply({ type: 'insertText', sheet: 'memo', paragraph: 'p1', at: 0, text: 'Title' });
  book.apply({ type: 'setToc', sheet: 'memo', toc: 'toc', levels: 1 });
  expect(entries()).toMatchObject({ entries: [{ paragraph: 'p1', level: 1, text: 'Title' }] });
  expect(book.toJson()).not.toContain('"entries"');
});
test('[DOCS-OBJECT-002] note labels follow reference order and deleting their text removes notes', () => {
  using book = memo();
  for (const [id, kind] of [
    ['a', 'foot'],
    ['b', 'end'],
    ['c', 'foot'],
  ] as const) {
    book.apply({
      type: 'insertNote',
      sheet: 'memo',
      paragraph: 'p1',
      at: 0,
      note: { id, kind, paragraphs: [p('note-' + id)] },
    });
  }
  const labels = () =>
    Object.fromEntries((book.doc('memo').notes ?? []).map((n) => [n.id, n.label]));
  expect(labels()).toEqual({ c: '1', a: '2', b: 'i' });
  book.apply({ type: 'deleteText', sheet: 'memo', paragraph: 'p1', from: 0, to: 1 });
  expect(labels()).toEqual({ a: '1', b: 'i' });
  book.apply({ type: 'setDoc', sheet: 'memo', blocks: [{ kind: 'paragraph', ...p('new') }] });
  expect(book.doc('memo').notes).toEqual([]);
});
