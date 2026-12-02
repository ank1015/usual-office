import { expect, test } from 'vitest';
import { Workbook, engineVersion, type Op } from '../../packages/core/src/index.ts';

const sheet = 'memo';
const paragraph = 'p1';
const mark = { id: 'revision', author: 'Ana', time: 42 };
const place = (at: number, p = paragraph) => ({ paragraph: p, at });
const insert = (at: number, text: string): Op => ({
  type: 'insertText',
  sheet,
  paragraph,
  at,
  text,
});
const del = (from: number, to: number): Op => ({ type: 'deleteText', sheet, paragraph, from, to });
function memo() {
  const book = Workbook.create();
  book.apply({ type: 'addTab', id: sheet, name: 'Memo', kind: 'doc' });
  book.apply(insert(0, 'abcd'));
  return book;
}
function change(book: Workbook, ops: Op[]) {
  return book.applyEnvelope({
    id: 'change',
    device: 'test',
    count: 1,
    time: { unixMs: 42, utcOffsetMinutes: 0 },
    author: { id: 'ana', name: 'Ana' },
    engine: engineVersion(),
    ops,
  });
}
const comment = {
  type: 'addComment',
  sheet,
  from: place(1),
  to: place(3),
  id: 'thread',
  author: 'Ana',
  text: 'Why?',
  at: 42,
} as const;
test('[DOCS-COMMENT-001] anchors follow their text through typing, splits, joins and deletion', () => {
  using book = memo();
  book.apply(comment);
  book.apply(insert(1, '<'));
  book.apply(insert(4, '>'));
  book.apply(insert(3, 'X'));
  book.apply({ type: 'splitParagraph', sheet, paragraph, at: 3, id: 'second' });
  expect(book.comments(sheet)[0]).toMatchObject({ from: place(2), to: place(2, 'second') });
  book.apply({ type: 'joinParagraphs', sheet, paragraph });
  const before = book.toJson();
  const { reverse } = change(book, [del(1, 6)]);
  expect(book.comments(sheet)[0]).toMatchObject({ from: place(1), to: place(1), deleted: true });
  change(book, reverse);
  expect(book.toJson()).toBe(before);
  book.apply({ type: 'resolveThread', thread: 'thread', resolved: true });
  book.apply({
    type: 'replyComment',
    thread: 'thread',
    id: 'reply',
    author: 'Ben',
    text: 'Yes',
    at: 52,
  });
  expect(book.comments(sheet)[0]).toMatchObject({
    resolved: false,
    messages: [{ id: 'thread' }, { id: 'reply' }],
  });
  book.apply({ type: 'deleteComment', id: 'thread' });
  expect(book.comments(sheet)).toEqual([]);
});
test('[DOCS-SUGGEST-001] runs and paragraph breaks carry authorship', () => {
  using book = memo();
  book.apply({ type: 'formatText', sheet, paragraph, from: 1, to: 3, marks: { deleted: mark } });
  book.apply({ type: 'splitParagraph', sheet, paragraph, at: 2, id: 'next' });
  book.apply({ type: 'setParagraph', sheet, paragraph: 'next', settings: { inserted: mark } });
  expect(book.doc(sheet).blocks).toMatchObject([
    { runs: [{ text: 'a' }, { text: 'b', deleted: mark }] },
    { inserted: mark, runs: [{ text: 'c', deleted: mark }, { text: 'd' }] },
  ]);
});
test('[DOCS-SUGGEST-002] selective accept and reject all undo exactly', () => {
  using book = memo();
  book.apply({ type: 'formatText', sheet, paragraph, from: 0, to: 2, marks: { deleted: mark } });
  book.apply({ type: 'splitParagraph', sheet, paragraph, at: 2, id: 'next' });
  book.apply({
    type: 'setParagraph',
    sheet,
    paragraph: 'next',
    settings: { inserted: { ...mark, id: 'break' } },
  });
  const before = book.toJson();
  const { reverse } = change(book, [{ type: 'acceptSuggestions', sheet, ids: [mark.id] }]);
  expect(book.doc(sheet).blocks).toMatchObject([{ runs: [] }, { inserted: { id: 'break' } }]);
  change(book, reverse);
  expect(book.toJson()).toBe(before);
  const rejected = change(book, [{ type: 'rejectSuggestions', sheet }]);
  expect(book.doc(sheet).blocks).toMatchObject([{ runs: [{ text: 'abcd' }] }]);
  change(book, rejected.reverse);
  expect(book.toJson()).toBe(before);
});
test('[DOCS-SUGGEST-003] a reviewed document reopens with its marks and deleted anchor', () => {
  using book = memo();
  book.apply(comment);
  book.apply(del(1, 3));
  book.apply({ type: 'formatText', sheet, paragraph, from: 0, to: 1, marks: { inserted: mark } });
  const saved = book.toJson();
  expect(JSON.parse(saved).version).toBe(22);
  using reopened = Workbook.fromJson(saved);
  expect(reopened.toJson()).toBe(saved);
});
test('[DOCS-SUGGEST-007] deleting a mixture of original text and own inserted text', () => {
  using book = memo();
  const before = book.toJson();
  const ops = book.suggestEdits(sheet, [insert(2, 'new'), del(1, 6)], mark);
  expect(book.toJson()).toBe(before);
  change(book, ops);
  expect(book.doc(sheet).blocks).toMatchObject([
    { runs: [{ text: 'a' }, { text: 'bc', deleted: mark }, { text: 'd' }] },
  ]);
});

test('[DOCS-SUGGEST-007] replacing a range spanning three paragraphs preserves all three until review', () => {
  using book = memo();
  book.apply({
    type: 'insertParagraphs',
    sheet,
    after: paragraph,
    paragraphs: [
      { id: 'b', style: 'Normal', runs: [{ text: 'middle' }] },
      { id: 'c', style: 'Normal', runs: [{ text: 'last' }] },
    ],
  });
  const before = book.toJson();
  const ops: Op[] = [
    { type: 'deleteText', sheet, paragraph: 'c', from: 0, to: 2 },
    del(2, 4),
    { type: 'removeParagraphs', sheet, paragraphs: ['b'] },
    { type: 'joinParagraphs', sheet, paragraph },
    insert(2, 'X'),
    insert(4, 'Y'),
  ];
  using ordinary = Workbook.fromJson(before);
  change(ordinary, ops);
  change(book, book.suggestEdits(sheet, ops, mark));
  expect(book.doc(sheet).blocks).toMatchObject([
    { joined: mark },
    { joined: mark, runs: [{ deleted: mark }] },
    { id: 'c' },
  ]);
  const reviewed = book.toJson();
  change(book, [{ type: 'rejectSuggestions', sheet }]);
  expect(book.toJson()).toBe(before);
  using accepted = Workbook.fromJson(reviewed);
  change(accepted, [{ type: 'acceptSuggestions', sheet }]);
  expect(accepted.doc(sheet)).toEqual(ordinary.doc(sheet));
});
