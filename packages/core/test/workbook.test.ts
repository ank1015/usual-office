import { describe, expect, test } from 'vitest';

import { CoreError, fromA1, toA1, Workbook, workbookFileVersion } from '../src/index.ts';

/** What `fn` threw: it must throw. */
function refused(fn: () => void): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('it was not refused');
}

describe('a workbook through the wasm engine', () => {
  test('takes operations, and lists its cells with their values', () => {
    using workbook = Workbook.create();
    const [sheet] = workbook.sheets();
    expect(sheet?.name).toBe('Sheet1');
    const id = sheet?.id ?? '';

    workbook.apply({ type: 'setCell', sheet: id, row: 1, col: 0, input: '42' });
    workbook.apply({ type: 'setCell', sheet: id, row: 0, col: 0, input: 'Total' });

    expect(workbook.cells(id)).toEqual([
      { row: 0, col: 0, input: 'Total', value: { type: 'text', value: 'Total' } },
      { row: 1, col: 0, input: '42', value: { type: 'number', value: 42 } },
    ]);
  });

  test('comes back from its file the same', () => {
    using workbook = Workbook.create();
    workbook.apply({ type: 'addSheet', id: 'two', name: 'Two' });
    workbook.apply({ type: 'setCell', sheet: 'two', row: 3, col: 2, input: 'TRUE' });
    const json = workbook.toJson();

    using opened = Workbook.fromJson(json);
    expect(opened.sheets()).toEqual(workbook.sheets());
    expect(opened.cells('two')).toEqual(workbook.cells('two'));
    expect(JSON.parse(json)).toMatchObject({
      format: 'usual-office/workbook',
      version: workbookFileVersion(),
    });
  });

  test('refuses what it cannot do with a CoreError that says its code', () => {
    using workbook = Workbook.create();

    const unknown = refused(() =>
      workbook.apply({ type: 'setCell', sheet: 'nope', row: 0, col: 0, input: 'x' }),
    );
    expect(unknown).toBeInstanceOf(CoreError);
    expect((unknown as CoreError).code).toBe('unknown_sheet');

    const last = refused(() =>
      workbook.apply({ type: 'removeSheet', sheet: workbook.sheets()[0]?.id ?? '' }),
    );
    expect((last as CoreError).code).toBe('last_visible_sheet');

    const newer = refused(() =>
      Workbook.fromJson(
        JSON.stringify({ format: 'usual-office/workbook', version: 999, sheets: [] }),
      ),
    );
    expect((newer as CoreError).code).toBe('newer_file');

    // Not an operation at all: what JavaScript can send that the types would not allow.
    const malformed = refused(() => workbook.apply({ type: 'explode' } as never));
    expect(malformed).toBeInstanceOf(CoreError);
  });

  test('turns addresses into cells and back', () => {
    expect(toA1(0, 0)).toBe('A1');
    expect(toA1(9, 27)).toBe('AB10');
    expect(fromA1('ab10')).toEqual({ row: 9, col: 27 });
    expect(() => fromA1('10AB')).toThrow(CoreError);
  });
});

test('the sheet model reads use the same CoreError boundary', () => {
  using workbook = Workbook.create();
  for (const read of [
    () => workbook.format('missing', 0, 0),
    () => workbook.formats('missing'),
    () => workbook.borders('missing'),
    () => workbook.merges('missing'),
    () => workbook.layout('missing'),
  ]) {
    expect(refused(read)).toMatchObject({ name: 'CoreError', code: 'unknown_sheet' });
  }
  for (const col of [-1, 1.5, 2 ** 32]) {
    expect(refused(() => workbook.format('sheet-1', 0, col))).toMatchObject({
      name: 'CoreError',
      code: 'out_of_bounds',
    });
  }
});
