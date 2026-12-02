import { expect, test } from 'vitest';
import { Workbook } from '@usual-office/core';
import { paginate } from '../layout.ts';
import { DocIndex } from '../model.ts';
import { partsOf, surfaceAt } from './indexes.ts';
import { removeNumbers } from './commands.ts';

const p = (id: string, ...lines: number[]) => ({ id, lines, before: 0, after: 0 });

test('the reference line moves with its note and later body lines use the remaining space', () => {
  const note = { id: 'n', paragraphs: [p('f', 30)] };
  const layout = paginate(
    [{ ...p('a', 20, 20, 20, 20, 20, 20), footnotes: new Map([[2, [note]]]) }],
    100,
    120,
  );
  expect(layout.pieces.get('a')?.map(({ line, page }) => [line, page])).toEqual([
    [0, 0],
    [2, 1],
    [4, 2],
  ]);
  expect(layout.pieces.get('f')).toEqual([{ line: 0, page: 1, noteTop: 70, margin: 0 }]);
});

test('two notes on one page share a rule, in reference order', () => {
  const layout = paginate(
    [
      {
        ...p('a', 10, 10),
        footnotes: new Map([
          [0, [{ id: 'n1', paragraphs: [p('a1', 18)] }]],
          [1, [{ id: 'n2', paragraphs: [p('a2', 20), p('b2', 15)] }]],
        ]),
      },
    ],
    100,
    120,
  );
  expect(layout.pages).toBe(1);
  expect(['a1', 'a2', 'b2'].map((id) => layout.pieces.get(id)?.[0]?.noteTop)).toEqual([47, 65, 85]);
});

test('a continuing footnote leaves room for body text on its final page', () => {
  const layout = paginate(
    [
      {
        ...p('body', 20, 25),
        footnotes: new Map([[0, [{ id: 'n', paragraphs: [p('f', 30, 30, 30, 30)] }]]]),
      },
    ],
    100,
    120,
  );
  expect(layout.pages).toBe(2);
  expect(layout.pieces.get('f')).toEqual([
    { line: 0, page: 0, margin: 0, noteTop: 40 },
    { line: 2, page: 1, margin: 60, noteTop: 40 },
  ]);
  expect(layout.pieces.get('body')?.at(-1)?.page).toBe(1);
});

test('each part indexes only its own paragraphs and number removal preserves authored text', () => {
  using book = Workbook.create();
  const sheet = 'doc';
  book.apply({ type: 'addTab', id: sheet, name: 'Document', kind: 'doc' });
  book.apply({
    type: 'setDocPart',
    sheet,
    part: 'header',
    paragraphs: [
      {
        id: 'h',
        style: 'Header',
        runs: [{ text: 'Memo ' }, { text: '\uFFFC', object: { kind: 'page' } }],
      },
    ],
  });
  const body = new DocIndex(book.doc(sheet));
  book.apply({
    type: 'insertNote',
    sheet,
    ...body.start(),
    note: {
      id: 'note',
      kind: 'foot',
      paragraphs: [{ id: 'f', style: 'Normal' }],
    },
  });
  const read = new DocIndex(book.doc(sheet));
  expect(read.has('h')).toBe(false);
  expect(surfaceAt(read, 'h')?.index.end()).toEqual({ paragraph: 'h', at: 6 });
  expect(surfaceAt(read, 'f')?.index.has('h')).toBe(false);
  expect(partsOf(read).references.get('note')).toEqual(body.start());
  for (const op of removeNumbers(read.doc, sheet)) book.apply(op);
  expect(book.doc(sheet).header?.[0]?.runs).toEqual([{ text: 'Memo ' }]);
});
