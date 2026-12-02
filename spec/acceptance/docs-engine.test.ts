// The acceptance tests of spec/docs/engine.md that the engine answers: a document's model, its
// operations, their undo, and the file.

import { describe, expect, test } from 'vitest';

import {
  CoreError,
  engineVersion,
  type Envelope,
  type Op,
  type Paragraph,
  Workbook,
} from '../../packages/core/src/index.ts';

const DOC = 'doc-1';

function book(paragraphs?: Paragraph[]): Workbook {
  const workbook = Workbook.create();
  workbook.apply({ type: 'addTab', id: DOC, name: 'Memo', kind: 'doc' });
  if (paragraphs !== undefined) workbook.apply({ type: 'setDoc', sheet: DOC, paragraphs });
  return workbook;
}

let count = 0;
function change(ops: Op[]): Envelope {
  count += 1;
  return {
    id: `change-${count}`,
    device: 'device',
    count,
    time: { unixMs: 1_800_000_000_000, utcOffsetMinutes: 0 },
    author: { id: 'ann', name: 'Ann' },
    engine: engineVersion(),
    ops,
  };
}

/** The code of the error `op` is refused with; the workbook is left as it was. */
function refused(workbook: Workbook, op: Op): string {
  const before = workbook.toJson();
  try {
    workbook.apply(op);
  } catch (error) {
    expect(error).toBeInstanceOf(CoreError);
    expect(workbook.toJson()).toBe(before);
    return (error as CoreError).code;
  }
  throw new Error(`${JSON.stringify(op)} was not refused`);
}

const texts = (workbook: Workbook) =>
  workbook.doc(DOC).paragraphs.map((p) => (p.runs ?? []).map((r) => r.text).join(''));

describe('[DOCS-MODEL-001] adding a document', () => {
  test('one empty Normal paragraph p1 on a Letter page, after the last tab', () => {
    using workbook = book();
    expect(workbook.sheets().map((s) => [s.name, s.kind])).toEqual([
      ['Sheet1', 'sheet'],
      ['Memo', 'doc'],
    ]);
    expect(workbook.doc(DOC)).toEqual({
      page: { width: 612, height: 792, margins: { top: 72, right: 72, bottom: 72, left: 72 } },
      paragraphs: [{ id: 'p1', style: 'Normal', runs: [] }],
    });
  });

  test('a tab as every other: renamed, moved, coloured, hidden, copied and removed', () => {
    using workbook = book([{ id: 'a', style: 'Title', runs: [{ text: 'Plan' }] }]);
    workbook.apply({ type: 'renameSheet', sheet: DOC, name: 'Plan' });
    workbook.apply({ type: 'moveSheet', sheet: DOC, to: 0 });
    workbook.apply({ type: 'setSheetColor', sheet: DOC, color: '#2f5496' });
    workbook.apply({ type: 'duplicateSheet', sheet: DOC, id: 'doc-2' });
    workbook.apply({ type: 'hideSheet', sheet: DOC });
    const tabs = workbook.sheets();
    expect(tabs.map((s) => [s.id, s.name, s.kind, s.hidden])).toEqual([
      [DOC, 'Plan', 'doc', true],
      ['doc-2', 'Copy of Plan', 'doc', false],
      [tabs[2]?.id, 'Sheet1', 'sheet', false],
    ]);
    expect(workbook.doc('doc-2').paragraphs).toEqual(workbook.doc(DOC).paragraphs);
    workbook.apply({ type: 'removeSheet', sheet: DOC });
    expect(() => workbook.doc(DOC)).toThrow(CoreError);
  });

  test('it has no cells', () => {
    using workbook = book();
    expect(refused(workbook, { type: 'setCell', sheet: DOC, row: 0, col: 0, input: '1' })).toBe(
      'not_a_grid',
    );
  });
});

describe('[DOCS-MODEL-002] reading it', () => {
  test('runs are normalized: none empty, none the same as the one beside it', () => {
    using workbook = book([
      {
        id: 'p1',
        style: 'Normal',
        runs: [{ text: 'a' }, { text: '' }, { text: 'b' }, { text: 'c', bold: true }],
      },
    ]);
    expect(workbook.doc(DOC).paragraphs[0]?.runs).toEqual([
      { text: 'ab' },
      { text: 'c', bold: true },
    ]);
  });

  test('labels are worked out from the paragraphs before, never kept', () => {
    using workbook = book([
      { id: 'a', style: 'Normal', runs: [], list: { kind: 'number', level: 0 } },
      { id: 'b', style: 'Normal', runs: [], list: { kind: 'number', level: 0 } },
      { id: 'c', style: 'Normal', runs: [], list: { kind: 'number', level: 1 } },
      { id: 'd', style: 'Normal', runs: [], list: { kind: 'number', level: 1 } },
      { id: 'e', style: 'Normal', runs: [], list: { kind: 'number', level: 2 } },
      { id: 'f', style: 'Normal', runs: [], list: { kind: 'number', level: 0, format: '(1)' } },
      { id: 'g', style: 'Normal', runs: [], list: { kind: 'number', level: 1 } },
      { id: 'h', style: 'Normal', runs: [], list: { kind: 'bullet', level: 1 } },
      { id: 'i', style: 'Normal', runs: [] },
      { id: 'j', style: 'Normal', runs: [], list: { kind: 'number', level: 0 }, label: '9.' },
    ]);
    expect(workbook.doc(DOC).paragraphs.map((p) => p.label)).toEqual([
      '1.',
      '2.',
      'a.',
      'b.',
      'i.',
      '(3)',
      'a.',
      '○',
      undefined,
      '1.',
    ]);
    expect(workbook.toJson()).not.toContain('"label"');
  });

  test('offsets are UTF-16 code units, and a paragraph has no line breaks or tabs', () => {
    using workbook = book([{ id: 'p1', style: 'Normal', runs: [{ text: 'a😀b' }] }]);
    workbook.apply({ type: 'insertText', sheet: DOC, paragraph: 'p1', at: 3, text: '!' });
    expect(texts(workbook)).toEqual(['a😀!b']);
    // Inside the emoji, and past the end.
    for (const at of [2, 6]) {
      expect(
        refused(workbook, { type: 'insertText', sheet: DOC, paragraph: 'p1', at, text: 'x' }),
      ).toBe('invalid_offset');
    }
    for (const text of ['a\nb', 'a\rb', 'a\tb']) {
      expect(
        refused(workbook, { type: 'insertText', sheet: DOC, paragraph: 'p1', at: 0, text }),
      ).toBe('invalid_doc');
    }
  });

  test('refused naming a tab that is not a document, or a paragraph that is not there', () => {
    using workbook = book();
    const sheet = workbook.sheets()[0]?.id ?? '';
    expect(
      refused(workbook, { type: 'insertText', sheet, paragraph: 'p1', at: 0, text: 'x' }),
    ).toBe('not_a_doc');
    expect(() => workbook.doc(sheet)).toThrow(/is not a document/);
    expect(
      refused(workbook, { type: 'insertText', sheet: DOC, paragraph: 'p9', at: 0, text: 'x' }),
    ).toBe('unknown_paragraph');
    expect(
      refused(workbook, { type: 'splitParagraph', sheet: DOC, paragraph: 'p1', at: 0, id: 'p1' }),
    ).toBe('duplicate_id');
  });
});

describe('[DOCS-MODEL-003] its styles', () => {
  test("Word's built-in styles", () => {
    using workbook = Workbook.create();
    const styles = workbook.docStyles();
    expect(styles.map((s) => s.name)).toEqual([
      'Normal',
      'No Spacing',
      'Heading 1',
      'Heading 2',
      'Heading 3',
      'Heading 4',
      'Heading 5',
      'Heading 6',
      'Title',
      'Subtitle',
      'Quote',
    ]);
    expect(styles[0]).toEqual({
      name: 'Normal',
      font: 'Calibri',
      size: 11,
      color: '#000000',
      spaceBefore: 0,
      spaceAfter: 8,
      lineSpacing: 1.08,
    });
    expect(styles.find((s) => s.name === 'Heading 1')).toEqual({
      name: 'Heading 1',
      font: 'Calibri Light',
      size: 16,
      color: '#2F5496',
      spaceBefore: 12,
      spaceAfter: 0,
      lineSpacing: 1.08,
      next: 'Normal',
    });
    expect(styles.find((s) => s.name === 'Quote')).toEqual({
      name: 'Quote',
      font: 'Calibri',
      size: 11,
      color: '#404040',
      italic: true,
      align: 'center',
      spaceBefore: 10,
      spaceAfter: 8,
      lineSpacing: 1.08,
      indentLeft: 43.2,
      indentRight: 43.2,
    });
    expect(styles.find((s) => s.name === 'Title')?.letterSpacing).toBe(-0.5);
  });

  test('a style that is not one of them is refused', () => {
    using workbook = book();
    expect(
      refused(workbook, { type: 'setParagraph', sheet: DOC, paragraph: 'p1', style: 'Body' }),
    ).toBe('unknown_style');
  });
});

describe('[DOCS-MODEL-004] text', () => {
  test('typed text takes the marks before it, or after it at the start', () => {
    using workbook = book([
      { id: 'p1', style: 'Normal', runs: [{ text: 'ab', bold: true }, { text: 'cd' }] },
    ]);
    workbook.apply({ type: 'insertText', sheet: DOC, paragraph: 'p1', at: 2, text: 'X' });
    workbook.apply({ type: 'insertText', sheet: DOC, paragraph: 'p1', at: 0, text: 'Y' });
    workbook.apply({
      type: 'insertText',
      sheet: DOC,
      paragraph: 'p1',
      at: 6,
      text: 'Z',
      marks: { italic: true },
    });
    expect(workbook.doc(DOC).paragraphs[0]?.runs).toEqual([
      { text: 'YabX', bold: true },
      { text: 'cd' },
      { text: 'Z', italic: true },
    ]);
  });

  test('formatText sets marks and null takes them out; deleteText takes text out', () => {
    using workbook = book([
      { id: 'p1', style: 'Normal', runs: [{ text: 'Hello world', color: '#FF0000' }] },
    ]);
    workbook.apply({
      type: 'formatText',
      sheet: DOC,
      paragraph: 'p1',
      from: 6,
      to: 11,
      marks: { bold: true, color: null },
    });
    expect(workbook.doc(DOC).paragraphs[0]?.runs).toEqual([
      { text: 'Hello ', color: '#FF0000' },
      { text: 'world', bold: true },
    ]);
    workbook.apply({ type: 'deleteText', sheet: DOC, paragraph: 'p1', from: 3, to: 8 });
    expect(workbook.doc(DOC).paragraphs[0]?.runs).toEqual([
      { text: 'Hel', color: '#FF0000' },
      { text: 'rld', bold: true },
    ]);
  });
});

describe('[DOCS-MODEL-005] paragraphs', () => {
  test('split at the end of a heading gives its next style; join puts the text back', () => {
    using workbook = book([
      { id: 'h', style: 'Heading 1', runs: [{ text: 'Plan' }] },
      { id: 'b', style: 'Normal', align: 'center', runs: [{ text: 'Body', italic: true }] },
    ]);
    workbook.apply({ type: 'splitParagraph', sheet: DOC, paragraph: 'h', at: 4, id: 'n' });
    workbook.apply({ type: 'splitParagraph', sheet: DOC, paragraph: 'h', at: 2, id: 'm' });
    expect(workbook.doc(DOC).paragraphs.map((p) => [p.id, p.style])).toEqual([
      ['h', 'Heading 1'],
      ['m', 'Heading 1'],
      ['n', 'Normal'],
      ['b', 'Normal'],
    ]);
    workbook.apply({ type: 'joinParagraphs', sheet: DOC, paragraph: 'n' });
    expect(workbook.doc(DOC).paragraphs.slice(2)).toEqual([
      { id: 'n', style: 'Normal', runs: [{ text: 'Body', italic: true }] },
    ]);
    expect(refused(workbook, { type: 'joinParagraphs', sheet: DOC, paragraph: 'n' })).toBe(
      'invalid_doc',
    );
  });

  test('setParagraph sets a style and settings, null taking one out', () => {
    using workbook = book();
    workbook.apply({
      type: 'setParagraph',
      sheet: DOC,
      paragraph: 'p1',
      style: 'Quote',
      settings: { align: 'justify', spaceAfter: 4, list: { kind: 'bullet', level: 0 } },
    });
    workbook.apply({
      type: 'setParagraph',
      sheet: DOC,
      paragraph: 'p1',
      settings: { spaceAfter: null },
    });
    expect(workbook.doc(DOC).paragraphs).toEqual([
      {
        id: 'p1',
        style: 'Quote',
        runs: [],
        align: 'justify',
        list: { kind: 'bullet', level: 0 },
        label: '•',
      },
    ]);
  });

  test('insertParagraphs, removeParagraphs and setDoc; a document keeps one paragraph', () => {
    using workbook = book();
    workbook.apply({
      type: 'insertParagraphs',
      sheet: DOC,
      after: undefined,
      paragraphs: [{ id: 'a', style: 'Title', runs: [{ text: 'First' }] }],
    });
    workbook.apply({
      type: 'insertParagraphs',
      sheet: DOC,
      after: 'p1',
      paragraphs: [
        { id: 'b', style: 'Normal', runs: [{ text: 'Last' }] },
        { id: 'c', style: 'Normal', runs: [] },
      ],
    });
    expect(workbook.doc(DOC).paragraphs.map((p) => p.id)).toEqual(['a', 'p1', 'b', 'c']);
    workbook.apply({ type: 'removeParagraphs', sheet: DOC, paragraphs: ['p1', 'c'] });
    expect(texts(workbook)).toEqual(['First', 'Last']);
    expect(
      refused(workbook, { type: 'removeParagraphs', sheet: DOC, paragraphs: ['a', 'b'] }),
    ).toBe('invalid_doc');
    workbook.apply({
      type: 'setDoc',
      sheet: DOC,
      paragraphs: [{ id: 'x', style: 'No Spacing', runs: [{ text: 'All new' }] }],
    });
    expect(texts(workbook)).toEqual(['All new']);
    expect(workbook.doc(DOC).page.width).toBe(612);
    expect(refused(workbook, { type: 'setDoc', sheet: DOC, paragraphs: [] })).toBe('invalid_doc');
  });
});

describe('[DOCS-MODEL-006] undo', () => {
  const start: Paragraph[] = [
    { id: 'h', style: 'Heading 2', runs: [{ text: 'Notes' }] },
    {
      id: 'a',
      style: 'Normal',
      align: 'center',
      list: { kind: 'number', level: 0, format: 'a)' },
      runs: [{ text: 'One ' }, { text: 'two', bold: true, color: '#C00000' }, { text: ' 😀' }],
    },
    { id: 'b', style: 'Quote', runs: [{ text: 'Three', italic: false }] },
  ];
  const edits: Op[] = [
    { type: 'insertText', sheet: DOC, paragraph: 'a', at: 4, text: 'and ' },
    { type: 'deleteText', sheet: DOC, paragraph: 'a', from: 2, to: 8 },
    {
      type: 'formatText',
      sheet: DOC,
      paragraph: 'a',
      from: 0,
      to: 6,
      marks: { bold: null, size: 14, font: 'Georgia' },
    },
    { type: 'splitParagraph', sheet: DOC, paragraph: 'h', at: 5, id: 'n' },
    { type: 'splitParagraph', sheet: DOC, paragraph: 'a', at: 3, id: 'm' },
    { type: 'joinParagraphs', sheet: DOC, paragraph: 'h' },
    { type: 'joinParagraphs', sheet: DOC, paragraph: 'a' },
    {
      type: 'setParagraph',
      sheet: DOC,
      paragraph: 'a',
      style: 'Title',
      settings: { align: null, indentFirst: -18, list: null },
    },
    {
      type: 'insertParagraphs',
      sheet: DOC,
      after: 'a',
      paragraphs: [{ id: 'n', style: 'Normal', runs: [{ text: 'New' }] }],
    },
    { type: 'removeParagraphs', sheet: DOC, paragraphs: ['h', 'b'] },
    { type: 'setDoc', sheet: DOC, paragraphs: [{ id: 'z', style: 'Normal', runs: [] }] },
  ];

  for (const edit of edits) {
    test(`${edit.type} gives back what puts the document as it was`, () => {
      using workbook = book(start);
      const before = workbook.doc(DOC);
      const applied = workbook.applyEnvelope(change([edit]));
      expect(applied.reverse.length).toBeGreaterThan(0);
      expect(workbook.doc(DOC)).not.toEqual(before);
      workbook.applyEnvelope(change(applied.reverse));
      expect(workbook.doc(DOC)).toEqual(before);
    });
  }

  test('a change of many edits is undone as one', () => {
    using workbook = book(start);
    const before = workbook.toJson();
    const applied = workbook.applyEnvelope(change(edits.slice(0, 9)));
    workbook.applyEnvelope(change(applied.reverse));
    expect(workbook.toJson()).toBe(before);
  });
});

describe('[DOCS-MODEL-008] kept in the file', () => {
  test('a workbook with a document is written at a new version and opened again the same', () => {
    using workbook = book([
      { id: 'h', style: 'Title', runs: [{ text: 'Report' }] },
      {
        id: 'a',
        style: 'Normal',
        align: 'justify',
        indentLeft: 36,
        indentRight: 12,
        indentFirst: -18,
        spaceBefore: 6,
        spaceAfter: 12,
        lineSpacing: 1.15,
        list: { kind: 'number', level: 2, format: 'I)' },
        runs: [
          { text: 'Sales ' },
          {
            text: 'rose',
            bold: true,
            italic: true,
            underline: true,
            strike: false,
            script: 'super',
            font: 'Georgia',
            size: 14.5,
            color: '#C00000',
            highlight: '#FFFF00',
          },
          { text: ' 12% 😀' },
        ],
      },
      { id: 'b', style: 'Normal', runs: [], list: { kind: 'bullet', level: 1, bullet: '★' } },
    ]);
    const json = workbook.toJson();
    const version = (JSON.parse(json) as { version: number }).version;
    using opened = Workbook.fromJson(json);
    expect(opened.doc(DOC)).toEqual(workbook.doc(DOC));
    expect(opened.sheets()).toEqual(workbook.sheets());
    expect(opened.toJson()).toBe(json);

    // Without a document, written as before.
    workbook.apply({ type: 'removeSheet', sheet: DOC });
    expect((JSON.parse(workbook.toJson()) as { version: number }).version).toBeLessThan(version);
  });
});
