import { Workbook } from '@usual-office/core';
import { expect, test } from 'vitest';
import { caretAt, DocIndex } from '../model.ts';
import { backspace, deleteForward } from '../edits.ts';

test('cell paragraphs are indexed in reading order and cannot join across cells', () => {
  using book = Workbook.create();
  book.apply({ type: 'addTab', id: 'doc', kind: 'doc', name: 'Memo' });
  book.apply({
    type: 'insertTable',
    sheet: 'doc',
    after: 'p1',
    table: {
      id: 'table',
      columns: [80, 80],
      rows: [
        {
          id: 'row',
          cells: ['a', 'b'].map((id) => ({
            id,
            paragraphs: [{ id: 'text-' + id, style: 'Normal' }],
          })),
        },
      ],
    },
  });
  const index = new DocIndex(book.doc('doc'));
  expect(index.paragraphs.map((p) => p.id)).toEqual(['p1', 'text-a', 'text-b']);
  expect(backspace(index, 'doc', caretAt({ paragraph: 'text-b', at: 0 }))).toBeUndefined();
  expect(deleteForward(index, 'doc', caretAt({ paragraph: 'text-a', at: 0 }))).toBeUndefined();
});
