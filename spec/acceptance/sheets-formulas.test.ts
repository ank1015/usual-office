// The acceptance tests of spec/sheets/formulas.md, through the engine.

import { describe, expect, test } from 'vitest';

import { fromA1, Workbook } from '../../packages/core/src/index.ts';

/** A workbook whose first sheet has these inputs, by address. */
function book(inputs: Record<string, string>): Workbook {
  const workbook = Workbook.create();
  put(workbook, first(workbook), inputs);
  return workbook;
}

function first(workbook: Workbook): string {
  return workbook.sheets()[0]?.id ?? '';
}

function put(workbook: Workbook, sheet: string, inputs: Record<string, string>) {
  for (const [address, input] of Object.entries(inputs)) {
    const { row, col } = fromA1(address);
    workbook.apply({ type: 'setCell', sheet, row, col, input });
  }
}

function cell(workbook: Workbook, address: string, sheet = first(workbook)) {
  const { row, col } = fromA1(address);
  return workbook.cells(sheet).find((c) => c.row === row && c.col === col);
}

function value(workbook: Workbook, address: string, sheet = first(workbook)) {
  return cell(workbook, address, sheet)?.value;
}

const num = (n: number) => ({ type: 'number', value: n });
const txt = (t: string) => ({ type: 'text', value: t });
const bool = (b: boolean) => ({ type: 'bool', value: b });
const err = (code: string) => ({ type: 'error', value: code });
const EMPTY = { type: 'empty' };

/** What a formula alone gives, in A1 of an empty sheet (or with `inputs` around it). */
function gives(formula: string, inputs: Record<string, string> = {}) {
  const workbook = book({ ...inputs, Z100: formula });
  return value(workbook, 'Z100');
}

describe('[SHEETS-FORMULA-001] formulas and text', () => {
  test('a formula keeps its input and gives its value', () => {
    const workbook = book({ A1: '=1+2' });
    expect(cell(workbook, 'A1')?.input).toBe('=1+2');
    expect(value(workbook, 'A1')).toEqual(num(3));
  });

  test('what cannot be read as a formula gives #ERROR!', () => {
    for (const formula of ['=', '=1+', '=(1', '=1)']) {
      expect(gives(formula), formula).toEqual(err('#ERROR!'));
    }
  });

  test('an apostrophe makes the rest text', () => {
    expect(value(book({ A1: "'=1+2" }), 'A1')).toEqual(txt('=1+2'));
    expect(value(book({ A1: "'42" }), 'A1')).toEqual(txt('42'));
  });
});

describe('[SHEETS-FORMULA-002] values and operators', () => {
  test.each([
    ['=2+3*4', num(14)],
    ['=(2+3)*4', num(20)],
    ['=10/4', num(2.5)],
    ['=2^3^2', num(64)],
    ['=-2^2', num(4)],
    ['=2-3-4', num(-5)],
    ['=50%', num(0.5)],
    ['=1e3', num(1000)],
    ['="a"&"b"', txt('ab')],
    ['=1&2', txt('12')],
    ['="say ""hi"""', txt('say "hi"')],
    ['=1<2', bool(true)],
    ['=2<=1', bool(false)],
    ['="a"="A"', bool(true)],
    ['=1="1"', bool(false)],
    ['=1<>2', bool(true)],
    ['="2"*3', num(6)],
    ['=TRUE+1', num(2)],
    ['=FALSE*5', num(0)],
  ])('%s', (formula, expected) => {
    expect(gives(formula)).toEqual(expected);
  });

  test('text that is no number, used as one, is #VALUE!', () => {
    expect(gives('="a"+1')).toEqual(err('#VALUE!'));
  });
});

describe('[SHEETS-FORMULA-003] references', () => {
  test('cells, in either case and with $', () => {
    for (const formula of ['=A1*3', '=a1*3', '=$A$1*3', '=$A1*3', '=A$1*3']) {
      expect(gives(formula, { A1: '2' }), formula).toEqual(num(6));
    }
  });

  test('ranges, whole columns and whole rows', () => {
    const inputs = { A1: '1', A2: '2', A3: '3', C2: '10', D2: '20' };
    expect(gives('=SUM(A1:A3)', inputs)).toEqual(num(6));
    expect(gives('=SUM(A:A)', inputs)).toEqual(num(6));
    expect(gives('=SUM(A:D)', inputs)).toEqual(num(36));
    expect(gives('=SUM(2:2)', inputs)).toEqual(num(32));
    expect(gives('=SUM(1:3)', inputs)).toEqual(num(36));
  });

  test("another sheet's cells, by name, quoted when it needs to be", () => {
    const workbook = book({});
    workbook.apply({ type: 'addSheet', id: 's2', name: 'Costs' });
    workbook.apply({ type: 'addSheet', id: 's3', name: "My o'costs" });
    put(workbook, 's2', { A1: '5', A2: '7' });
    put(workbook, 's3', { B2: '4' });
    put(workbook, first(workbook), {
      A1: '=Costs!A1+1',
      A2: '=SUM(costs!A1:A2)',
      A3: "='My o''costs'!B2*2",
    });
    expect(value(workbook, 'A1')).toEqual(num(6));
    expect(value(workbook, 'A2')).toEqual(num(12));
    expect(value(workbook, 'A3')).toEqual(num(8));
  });

  test('an empty cell is nothing, 0 as a number and "" as text', () => {
    expect(gives('=A9')).toEqual(EMPTY);
    expect(gives('=A9+1')).toEqual(num(1));
    expect(gives('=A9&"x"')).toEqual(txt('x'));
  });

  test('a reference past the sheet, or to no such sheet, is #REF!', () => {
    expect(gives('=A1048577')).toEqual(err('#REF!'));
    expect(gives('=XFE1')).toEqual(err('#REF!'));
    expect(gives('=Nowhere!A1')).toEqual(err('#REF!'));
  });
});

describe('[SHEETS-FORMULA-004] recalculation', () => {
  test('a change reaches every formula that depends on it, on any sheet', () => {
    const workbook = book({ A1: '1', B1: '=A1*2', C1: '=B1+1' });
    workbook.apply({ type: 'addSheet', id: 's2', name: 'Other' });
    put(workbook, 's2', { A1: '=Sheet1!C1*10' });
    expect(value(workbook, 'C1')).toEqual(num(3));
    expect(value(workbook, 'A1', 's2')).toEqual(num(30));

    put(workbook, first(workbook), { A1: '5' });
    expect(value(workbook, 'B1')).toEqual(num(10));
    expect(value(workbook, 'C1')).toEqual(num(11));
    expect(value(workbook, 'A1', 's2')).toEqual(num(110));

    // Emptying a cell is a change too.
    put(workbook, first(workbook), { A1: '' });
    expect(value(workbook, 'C1')).toEqual(num(1));
  });

  test('adding a sheet a formula refers to gives it its value', () => {
    const workbook = book({ A1: '=Later!A1+1' });
    expect(value(workbook, 'A1')).toEqual(err('#REF!'));
    workbook.apply({ type: 'addSheet', id: 's2', name: 'Later' });
    expect(value(workbook, 'A1')).toEqual(num(1));
  });

  test('renaming a sheet rewrites the formulas that refer to it', () => {
    const workbook = book({ A1: '=Costs!A1+1', A2: "='Costs'!A1" });
    workbook.apply({ type: 'addSheet', id: 's2', name: 'Costs' });
    put(workbook, 's2', { A1: '5' });
    workbook.apply({ type: 'renameSheet', sheet: 's2', name: 'My spending' });
    expect(cell(workbook, 'A1')?.input).toBe("='My spending'!A1+1");
    expect(value(workbook, 'A1')).toEqual(num(6));
    expect(value(workbook, 'A2')).toEqual(num(5));
  });

  test('removing a sheet leaves its formulas as written, giving #REF!', () => {
    const workbook = book({ A1: '=Costs!A1+1' });
    workbook.apply({ type: 'addSheet', id: 's2', name: 'Costs' });
    put(workbook, 's2', { A1: '5' });
    expect(value(workbook, 'A1')).toEqual(num(6));
    workbook.apply({ type: 'removeSheet', sheet: 's2' });
    expect(cell(workbook, 'A1')?.input).toBe('=Costs!A1+1');
    expect(value(workbook, 'A1')).toEqual(err('#REF!'));
  });
});

describe('[SHEETS-FORMULA-005] errors', () => {
  test.each([
    ['=1/0', '#DIV/0!'],
    ['=1/A9', '#DIV/0!'],
    ['=FOO(1)', '#NAME?'],
    ['=abc', '#NAME?'],
    ['=NA()', '#N/A'],
    ['=10^400', '#NUM!'],
  ])('%s gives %s', (formula, code) => {
    expect(gives(formula)).toEqual(err(code));
  });

  test('an error a formula uses is what it gives', () => {
    const workbook = book({ A1: '=1/0', B1: '=A1+1', C1: '=SUM(A1, 2)' });
    expect(value(workbook, 'B1')).toEqual(err('#DIV/0!'));
    expect(value(workbook, 'C1')).toEqual(err('#DIV/0!'));
  });

  test('IF works out only the branch it takes', () => {
    expect(gives('=IF(TRUE, 1, 1/0)')).toEqual(num(1));
    expect(gives('=IF(FALSE, 1/0, 2)')).toEqual(num(2));
  });

  test('a formula that depends on itself is #REF!', () => {
    const workbook = book({ A1: '=B1', B1: '=A1', C1: '=C1+1', D1: '=A1+1' });
    expect(value(workbook, 'A1')).toEqual(err('#REF!'));
    expect(value(workbook, 'B1')).toEqual(err('#REF!'));
    expect(value(workbook, 'C1')).toEqual(err('#REF!'));
    expect(value(workbook, 'D1')).toEqual(err('#REF!'));
    // Breaking the loop gives values again.
    put(workbook, first(workbook), { B1: '3' });
    expect(value(workbook, 'A1')).toEqual(num(3));
    expect(value(workbook, 'D1')).toEqual(num(4));
  });
});

describe('[SHEETS-FORMULA-006] the first functions', () => {
  const inputs = { A1: '1', A2: '2', A3: 'text', A4: 'TRUE', A6: '4' };
  test.each([
    // In a range only numbers count: A3 (text), A4 (a boolean) and A5 (empty) are left out.
    ['=SUM(A1:A6)', num(7)],
    ['=SUM(TRUE, "2", 3)', num(6)],
    ['=AVERAGE(A1:A6)', num(7 / 3)],
    ['=MIN(A1:A6)', num(1)],
    ['=MAX(A1:A6)', num(4)],
    ['=MIN(A3)', num(0)],
    ['=COUNT(A1:A6)', num(3)],
    // Not empty: A1, A2, A3, A4, A6.
    ['=COUNTA(A1:A6)', num(5)],
    ['=IF(A1>0, "yes", "no")', txt('yes')],
    ['=IF(0, "yes")', bool(false)],
    ['=IF(2, "yes")', txt('yes')],
    ['=AND(TRUE, 1)', bool(true)],
    ['=AND(TRUE, 0)', bool(false)],
    ['=OR(FALSE, 0, 1)', bool(true)],
    ['=NOT(TRUE)', bool(false)],
    ['=ROUND(2.5)', num(3)],
    ['=ROUND(-2.5)', num(-3)],
    ['=ROUND(3.14159, 2)', num(3.14)],
    ['=ROUND(1234, -2)', num(1200)],
    ['=ABS(-4)', num(4)],
    ['=CONCATENATE("x", 2.5, TRUE)', txt('x2.5TRUE')],
    ['=LEN("hello")', num(5)],
    ['=UPPER("Hello")', txt('HELLO')],
    ['=lower("Hello")', txt('hello')],
  ])('%s', (formula, expected) => {
    expect(gives(formula, inputs)).toEqual(expected);
  });

  test('SUM of a text given directly that is no number is #VALUE!', () => {
    expect(gives('=SUM("a")')).toEqual(err('#VALUE!'));
  });

  test('AVERAGE of no numbers is #DIV/0!', () => {
    expect(gives('=AVERAGE(A1:A2)')).toEqual(err('#DIV/0!'));
  });
});

describe('[SHEETS-FORMULA-008] kept, and fast', () => {
  test('a file keeps formulas, and gives the same values when opened', () => {
    const workbook = book({ A1: '2', B1: '=A1*3', C1: '=B1&"!"' });
    using opened = Workbook.fromJson(workbook.toJson());
    expect(cell(opened, 'B1')?.input).toBe('=A1*3');
    expect(value(opened, 'B1')).toEqual(num(6));
    expect(value(opened, 'C1')).toEqual(txt('6!'));
  });

  test('a chain of 10,000 formulas is worked out, right and within 2 seconds', () => {
    const started = performance.now();
    const workbook = Workbook.create();
    const sheet = first(workbook);
    workbook.apply({ type: 'setCell', sheet, row: 0, col: 0, input: '1' });
    for (let row = 1; row < 10_000; row++) {
      workbook.apply({ type: 'setCell', sheet, row, col: 0, input: `=A${row}+1` });
    }
    expect(value(workbook, 'A10000')).toEqual(num(10_000));
    workbook.apply({ type: 'setCell', sheet, row: 0, col: 0, input: '11' });
    expect(value(workbook, 'A10000')).toEqual(num(10_010));
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
