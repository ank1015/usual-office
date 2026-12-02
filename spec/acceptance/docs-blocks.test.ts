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
