import { describe, expect, test } from 'vitest';

import { argumentIndex, syntaxParts } from './catalog.ts';
import {
  callAtCaret,
  canPointAt,
  closeParentheses,
  cycleReference,
  nameAtCaret,
  referenceColors,
  references,
  sheetPrefix,
  tokenize,
} from './tokens.ts';

const refs = (text: string) => references(tokenize(text)).map((r) => r.text);

describe('references', () => {
  test('cells, ranges, whole columns and rows, other sheets', () => {
    expect(refs('=SUM(B4:B8)+$A$1*c3')).toEqual(['B4:B8', '$A$1', 'c3']);
    expect(refs('=A:A+2:4+A2:A')).toEqual(['A:A', '2:4', 'A2:A']);
    expect(refs("=Sheet2!A1+'My costs'!B2:C3")).toEqual(['Sheet2!A1', "'My costs'!B2:C3"]);
    expect(references(tokenize("='It''s'!A1"))[0]?.sheet).toBe("It's");
  });

  test('not functions, text or names', () => {
    expect(refs('=LOG10(1)+"A1"+SUM+A')).toEqual([]);
  });

  test('the same cells have the same colour', () => {
    const colors = referenceColors(references(tokenize('=A1+B2+$A$1')));
    expect(colors[0]).toBe(colors[2]);
    expect(colors[0]).not.toBe(colors[1]);
  });
});

describe('where a reference can go', () => {
  test.each([
    ['=', 1, true],
    ['=SUM(', 5, true],
    ['=SUM(A1,', 8, true],
    ['=1+', 3, true],
    ['=SUM()', 5, true],
    ['=A1', 3, false],
    ['=SUM', 4, false],
    ['=1%', 3, false],
    ['A', 1, false],
    ['=SUM(A1)', 5, false],
  ] as const)('%s at %i', (text, caret, can) => {
    expect(canPointAt(text, caret)).toBe(can);
  });
});

test('the name typed, for suggestions', () => {
  expect(nameAtCaret('=su', 3)).toEqual({ start: 1, name: 'su' });
  expect(nameAtCaret('=A1+COU', 7)).toEqual({ start: 4, name: 'COU' });
  expect(nameAtCaret('=Sheet1!A', 9)).toBeUndefined();
  expect(nameAtCaret('="su', 4)).toBeUndefined();
  expect(nameAtCaret('su', 2)).toBeUndefined();
});

test('the call around the caret, and its argument', () => {
  expect(callAtCaret('=SUM(', 5)).toEqual({ name: 'SUM', argument: 0 });
  expect(callAtCaret('=IF(A1, ROUND(2', 15)).toEqual({ name: 'ROUND', argument: 0 });
  expect(callAtCaret('=IF(A1, ROUND(2), 3', 19)).toEqual({ name: 'IF', argument: 2 });
  expect(callAtCaret('=SUM(1)', 7)).toBeUndefined();
});

test('F4 cycles the reference at the caret', () => {
  const seen = ['=A1+1'];
  for (let i = 0; i < 4; i++) seen.push(cycleReference(seen.at(-1) ?? '', 2)?.text ?? '');
  expect(seen).toEqual(['=A1+1', '=$A$1+1', '=A$1+1', '=$A1+1', '=A1+1']);
  expect(cycleReference('=Sheet2!A1:B2', 13)?.text).toBe('=Sheet2!$A$1:$B$2');
});

test('open parentheses are closed', () => {
  expect(closeParentheses('=SUM(A1, ROUND(2')).toBe('=SUM(A1, ROUND(2))');
  expect(closeParentheses('=")("')).toBe('=")("');
});

test('a sheet name is quoted when it needs to be', () => {
  expect(sheetPrefix('Sheet2')).toBe('Sheet2!');
  expect(sheetPrefix("My costs's")).toBe("'My costs''s'!");
});

test('a syntax’s arguments, and which one is typed', () => {
  const { args } = syntaxParts('SUM(value1, [value2, …])');
  expect(args).toEqual(['value1', '[value2, …]']);
  expect(argumentIndex(args, 0)).toBe(0);
  expect(argumentIndex(args, 5)).toBe(1);
  expect(argumentIndex(['a', 'b'], 2)).toBeUndefined();
});
