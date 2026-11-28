import { describe, expect, test } from 'vitest';

import { fromTsv, literal, toTsv } from './clipboard.ts';

describe('tab-separated text', () => {
  test('is written as Sheets writes it: a cell with a line break or a tab quoted', () => {
    expect(
      toTsv([
        ['a', 'b'],
        ['c', ''],
      ]),
    ).toBe('a\tb\nc\t');
    expect(toTsv([['two\nlines', 'say "hi"', 'tab\there']])).toBe(
      '"two\nlines"\tsay "hi"\t"tab\there"',
    );
  });

  test('is read back, quotes undone and a last line break ignored', () => {
    expect(fromTsv('a\tb\r\nc\t\n')).toEqual([
      ['a', 'b'],
      ['c', ''],
    ]);
    expect(fromTsv('"two\nlines"\t"a ""quote"""')).toEqual([['two\nlines', 'a "quote"']]);
    for (const grid of [
      [['x', '"y"\tz', 'w\nv']],
      [['']],
      [
        ['1', '2'],
        ['3', '4'],
      ],
    ]) {
      expect(fromTsv(toTsv(grid))).toEqual(grid);
    }
  });

  test('a cell that only starts with a quote is not quoted', () => {
    expect(fromTsv('"hello" world\tnext')).toEqual([['"hello" world', 'next']]);
    expect(fromTsv('"open')).toEqual([['"open']]);
  });
});

test('a literal input reads back as the same text', () => {
  expect(literal('Rent')).toBe('Rent');
  for (const text of ['12', ' 1e5 ', 'TRUE', 'false', '=A1', "'quoted", '', '  ', '-.5']) {
    expect(literal(text)).toBe(`'${text}`);
  }
});
