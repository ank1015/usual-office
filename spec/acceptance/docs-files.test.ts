// The acceptance tests of spec/docs/files.md that the engine answers: a document written as a
// Word file (.docx), and a .docx read into one.

import { readFileSync } from 'node:fs';

import { assert, describe, expect, test } from 'vitest';

import {
  CoreError,
  type Doc,
  docFromDocx,
  type Paragraph,
  Workbook,
} from '../../packages/core/src/index.ts';

const DOC = 'doc-1';

function book(paragraphs: Paragraph[]): Workbook {
  const workbook = Workbook.create();
  workbook.apply({ type: 'addTab', id: DOC, name: 'Memo', kind: 'doc' });
  workbook.apply({ type: 'setDoc', sheet: DOC, paragraphs });
  return workbook;
}

/** The parts of a zip whose parts are stored, as a .docx written here is: name and text. */
function parts(zip: Uint8Array): Map<string, string> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const found = new Map<string, string>();
  let at = 0;
  // Local headers, one after the other, until the central directory.
  while (view.getUint32(at, true) === 0x04034b50) {
    expect(view.getUint16(at + 8, true), 'stored').toBe(0);
    // 1980-01-01 00:00, as MS-DOS writes it.
    expect([view.getUint16(at + 10, true), view.getUint16(at + 12, true)]).toEqual([0, 0x21]);
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const extra = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(zip.subarray(at + 30, at + 30 + nameLength));
    const start = at + 30 + nameLength + extra;
    found.set(name, new TextDecoder().decode(zip.subarray(start, start + size)));
    at = start + size;
  }
  expect(view.getUint32(at, true), 'the central directory').toBe(0x02014b50);
  return found;
}

const everything: Paragraph[] = [
  { id: 'p1', style: 'Title', runs: [{ text: 'Plan' }] },
  { id: 'p2', style: 'Heading 1', runs: [{ text: 'Goals & <aims>' }] },
  {
    id: 'p3',
    style: 'Normal',
    align: 'justify',
    indentLeft: 18,
    indentFirst: -9,
    spaceBefore: 6,
    spaceAfter: 0,
    lineSpacing: 1.15,
    runs: [
      { text: 'b', bold: true },
      { text: 'i', italic: true },
      { text: 'u', underline: true },
      { text: 's', strike: true },
      { text: '2', script: 'sub' },
      { text: '3', script: 'super' },
      { text: 'Georgia', font: 'Georgia', size: 13.5 },
      { text: 'red', color: '#C00000' },
      { text: 'yellow', highlight: '#FFFF00' },
      { text: 'peach', highlight: '#FFDAB9' },
      { text: 'not bold', bold: false },
    ],
  },
  { id: 'p4', style: 'Quote', align: 'right', indentRight: 36, runs: [{ text: 'Said.' }] },
  { id: 'p5', style: 'No Spacing', runs: [] },
  { id: 'p6', style: 'Subtitle', runs: [{ text: 'sub' }] },
  { id: 'p7', style: 'Normal', list: { kind: 'bullet', level: 0 }, runs: [{ text: 'a' }] },
  {
    id: 'p8',
    style: 'Normal',
    list: { kind: 'bullet', level: 1, bullet: '✓' },
    runs: [{ text: 'b' }],
  },
  { id: 'p9', style: 'Normal', list: { kind: 'number', level: 0 }, runs: [{ text: 'one' }] },
  {
    id: 'p10',
    style: 'Normal',
    list: { kind: 'number', level: 1, format: 'a)' },
    runs: [{ text: 'one a' }],
  },
  { id: 'p11', style: 'Normal', list: { kind: 'number', level: 0 }, runs: [{ text: 'two' }] },
  { id: 'p12', style: 'Normal', runs: [{ text: 'between' }] },
  {
    id: 'p13',
    style: 'Heading 2',
    list: { kind: 'number', level: 0, format: 'I.' },
    runs: [{ text: 'one again, as I.' }],
  },
];

describe('[DOCS-FILE-001] the file', () => {
  test("a zip of Word's parts, stored, the same for the same document", () => {
    using workbook = book(everything);
    const docx = workbook.docx(DOC);
    expect([...parts(docx).keys()]).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'docProps/core.xml',
      'docProps/app.xml',
      'word/document.xml',
      'word/styles.xml',
      'word/numbering.xml',
      'word/settings.xml',
      'word/fontTable.xml',
      'word/_rels/document.xml.rels',
    ]);
    expect(workbook.docx(DOC)).toEqual(docx);
    const files = parts(docx);
    expect(files.get('docProps/core.xml')).toContain('<dc:title>Memo</dc:title>');
    expect(files.get('docProps/app.xml')).toContain('<Application>Usual Office</Application>');
    expect(files.get('word/settings.xml')).toContain('w:name="compatibilityMode"');
    expect(files.get('[Content_Types].xml')).toContain(
      'PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"',
    );
  });

  test('only a document is written as one', () => {
    using workbook = book(everything);
    expect(() => workbook.docx('sheet-1')).toThrow(expect.objectContaining({ code: 'not_a_doc' }));
    expect(() => workbook.docx('none')).toThrow(expect.objectContaining({ code: 'unknown_sheet' }));
  });
});

describe('[DOCS-FILE-002] its styles', () => {
  test("Word's IDs and names, with their looks, and Calibri 11 by default", () => {
    using workbook = book(everything);
    const styles = parts(workbook.docx(DOC)).get('word/styles.xml') ?? '';
    for (const [id, name] of [
      ['Normal', 'Normal'],
      ['NoSpacing', 'No Spacing'],
      ['Heading1', 'heading 1'],
      ['Heading6', 'heading 6'],
      ['Title', 'Title'],
      ['Subtitle', 'Subtitle'],
      ['Quote', 'Quote'],
    ]) {
      expect(styles).toContain(`w:styleId="${id}"><w:name w:val="${name}"/>`);
    }
    // Heading 1: Calibri Light 16 (32 half-points), #2F5496, 12 points before (240 twips).
    const heading = /<w:style [^>]*w:styleId="Heading1">.*?<\/w:style>/.exec(styles)?.[0] ?? '';
    expect(heading).toContain('w:ascii="Calibri Light"');
    expect(heading).toContain('<w:sz w:val="32"/>');
    expect(heading).toContain('<w:color w:val="2F5496"/>');
    expect(heading).toContain('w:before="240"');
    const defaults = /<w:docDefaults>.*?<\/w:docDefaults>/.exec(styles)?.[0] ?? '';
    expect(defaults).toContain('w:ascii="Calibri"');
    expect(defaults).toContain('<w:sz w:val="22"/>');
    expect(defaults).toContain('w:after="160" w:line="259" w:lineRule="auto"');
    const document = parts(workbook.docx(DOC)).get('word/document.xml') ?? '';
    expect(document).toContain('<w:pStyle w:val="Heading1"/>');
    expect(document).not.toContain('<w:pStyle w:val="Normal"/>');
  });
});

describe('[DOCS-FILE-003] its paragraphs and page', () => {
  test("marks and settings in Word's units; a highlight Word has by name, others as shading", () => {
    using workbook = book(everything);
    const document = parts(workbook.docx(DOC)).get('word/document.xml') ?? '';
    expect(document).toContain('Goals &amp; &lt;aims&gt;');
    for (const xml of [
      '<w:b/>',
      '<w:i/>',
      '<w:u w:val="single"/>',
      '<w:strike/>',
      '<w:vertAlign w:val="subscript"/>',
      '<w:vertAlign w:val="superscript"/>',
      '<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:eastAsia="Georgia" w:cs="Georgia"/>',
      '<w:sz w:val="27"/>',
      '<w:color w:val="C00000"/>',
      '<w:highlight w:val="yellow"/>',
      '<w:shd w:val="clear" w:color="auto" w:fill="FFDAB9"/>',
      '<w:b w:val="0"/>',
      '<w:jc w:val="both"/>',
      '<w:ind w:left="360" w:hanging="180"/>',
      '<w:spacing w:before="120" w:after="0" w:line="276" w:lineRule="auto"/>',
      '<w:ind w:right="720"/><w:jc w:val="right"/>',
      // Letter, with 1 inch margins.
      '<w:pgSz w:w="12240" w:h="15840"/>',
      '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"',
    ]) {
      expect(document).toContain(xml);
    }
  });

  test('a page wider than tall is landscape', () => {
    using workbook = Workbook.fromDoc(DOC, 'Wide', {
      page: { width: 792, height: 612, margins: { top: 36, right: 36, bottom: 36, left: 36 } },
      blocks: [{ kind: 'paragraph', id: 'p1', style: 'Normal', runs: [] }],
      header: [],
      footer: [],
      notes: [],
    });
    const document = parts(workbook.docx(DOC)).get('word/document.xml') ?? '';
    expect(document).toContain('<w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/>');
    expect(document).toContain('<w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"');
  });
});

describe('[DOCS-FILE-004] its lists', () => {
  test('each level shows what the document shows, indented 36 points a level', () => {
    using workbook = book(everything);
    const numbering = parts(workbook.docx(DOC)).get('word/numbering.xml') ?? '';
    expect(numbering).toContain('<w:numFmt w:val="bullet"/><w:lvlText w:val="✓"/>');
    expect(numbering).toContain('<w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%2)"/>');
    expect(numbering).toContain('<w:numFmt w:val="upperRoman"/><w:lvlText w:val="%1."/>');
    expect(numbering).toContain('<w:ind w:left="1440" w:hanging="360"/>');
  });

  test('a list started again after a paragraph in no list is one Word starts again', () => {
    using workbook = book(everything);
    const numbering = parts(workbook.docx(DOC)).get('word/numbering.xml') ?? '';
    // "one", "two", then "between", then "one again": Word would count on to 3; it is a list
    // of its own, starting at 1.
    expect(numbering.match(/<w:num w:numId=/g)?.length).toBeGreaterThan(1);
    const document = parts(workbook.docx(DOC)).get('word/document.xml') ?? '';
    const lists = [...document.matchAll(/<w:numId w:val="(\d+)"\/>/g)].map((m) => m[1]);
    // p9, p10 and p11 are in one list; p13 is not in theirs.
    expect(lists[2]).toBe(lists[4]);
    expect(lists[5]).not.toBe(lists[2]);
  });
});

describe('[DOCS-FILE-005] reading it', () => {
  test('a document as setDoc takes one, with IDs p1, p2, …; and a workbook of it', () => {
    using written = book(everything);
    const read = docFromDocx(written.docx(DOC));
    expect(read.doc.blocks.map((p) => p.id)).toEqual(everything.map((_, i) => `p${i + 1}`));
    using opened = Workbook.fromDoc('d', 'Plan', read.doc);
    expect(opened.sheets()).toEqual([
      { id: 'd', name: 'Plan', kind: 'doc', color: null, hidden: false },
    ]);
    using other = book([{ id: 'x', style: 'Normal', runs: [] }]);
    other.apply({ type: 'setDoc', sheet: DOC, blocks: read.doc.blocks });
    expect(other.doc(DOC).blocks).toEqual(opened.doc('d').blocks);
  });

  test('what is not a Word file is refused, saying why', () => {
    for (const bytes of [new Uint8Array(), new TextEncoder().encode('not a zip')]) {
      try {
        docFromDocx(bytes);
        throw new Error('read');
      } catch (error) {
        expect(error).toBeInstanceOf(CoreError);
        expect((error as CoreError).code).toBe('invalid_docx');
        expect((error as CoreError).message).toContain('not a zip');
      }
    }
  });
});

/** `fixtures/word.docx`: a .docx as Word writes one (see `crates/core/tests/docx.rs`). */
function word() {
  const bytes = readFileSync(
    new URL('../../crates/core/tests/fixtures/word.docx', import.meta.url),
  );
  return docFromDocx(new Uint8Array(bytes));
}

describe('[DOCS-FILE-006] what is read', () => {
  test("paragraphs in order, wherever they are, each with its look as Word's", () => {
    const { doc } = word();
    const paragraphs = doc.blocks.map((block) => {
      assert(block.kind === 'paragraph', `expected paragraph at ${block.id}`);
      return block;
    });
    expect(paragraphs.map((p) => (p.runs ?? []).map((r) => r.text).join(''))).toEqual([
      'Project plan',
      'Goals',
      // A tab and a line break as spaces, the field's shown page number, no hidden text.
      'We ship on time and well. Tab then break. Shaded marked page 3 of the plan, see the site.',
      // The deletion tracked is not there, the insertion is.
      'Kept text, inserted.',
      'First point',
      'Under it',
      'Under that',
      'Step one',
      'Step one, a',
      'My own style',
      'Cell A1',
      'Cell B1',
      'After the table, with a box.',
      'In the text box',
      'Said and done.',
      'Arial heading',
    ]);
    expect(paragraphs.map((p) => p.style)).toEqual([
      'Title',
      'Heading 1',
      ...Array<string>(12).fill('Normal'),
      'Quote',
      'Heading 2',
    ]);
    const marks = paragraphs[2]?.runs?.filter((r) => Object.keys(r).length > 1);
    expect(marks).toEqual([
      { text: 'on time', bold: true },
      // The Emphasis character style, and its own colour.
      { text: 'well', italic: true, color: '#C00000' },
      { text: 'Shaded', highlight: '#FFDAB9' },
      { text: 'marked', highlight: '#00FF00' },
      { text: 'the site', underline: true, color: '#0563C1' },
    ]);
    // A style none of the document's: Normal, with what it set as its own.
    expect(paragraphs[9]).toMatchObject({
      style: 'Normal',
      spaceBefore: 6,
      runs: [{ text: 'My own style', bold: true, color: '#7030A0' }],
    });
    // Its Heading 2 is in Arial: its text says so.
    expect(paragraphs[15]?.runs).toEqual([{ text: 'Arial heading', font: 'Arial' }]);
    // List Paragraph has no space between its own.
    expect(paragraphs.slice(4, 9).map((p) => p.spaceAfter)).toEqual([0, 0, 0, 0, undefined]);
  });
});

describe('[DOCS-FILE-007] its lists and page', () => {
  test("Word's bullets as the characters they show, its numbers in the document's formats", () => {
    const { doc } = word();
    using opened = Workbook.fromDoc(DOC, 'Word', doc);
    const lists = opened
      .doc(DOC)
      .blocks.filter((b) => b.kind === 'paragraph')
      .filter((p) => p.list !== undefined);
    expect(lists.map((p) => [p.list, p.label])).toEqual([
      [{ kind: 'bullet', level: 0 }, '•'],
      [{ kind: 'bullet', level: 1 }, '○'],
      [{ kind: 'bullet', level: 2 }, '▪'],
      [{ kind: 'number', level: 0 }, '1.'],
      [{ kind: 'number', level: 1, format: 'a)' }, 'a)'],
    ]);
  });

  test("the last section's page: A4, 1 inch margins", () => {
    const { doc } = word();
    expect(doc.page).toEqual({
      headerDistance: 36,
      footerDistance: 36,
      width: 595.3,
      height: 841.9,
      margins: { top: 72, right: 72, bottom: 72, left: 72 },
    } satisfies Doc['page']);
  });
});

describe('[DOCS-FILE-008] what is left out, counted', () => {
  test('each kind of thing a document cannot hold', () => {
    expect(word().leftOut).toEqual({
      pictures: 1,
      tables: 1,
      textBoxes: 1,
      equations: 0,
      notes: 1,
      comments: 1,
      headersAndFooters: 1,
      links: 1,
      trackedChanges: 2,
      breaks: 1,
      styles: 1,
    });
  });
});

describe('[DOCS-FILE-009] the same, there and back', () => {
  test('every paragraph, run, mark, setting, style, list, label and the page', () => {
    using written = Workbook.fromDoc(DOC, 'Memo', {
      page: {
        width: 595.3,
        height: 841.9,
        margins: { top: 54, right: 36.05, bottom: 54, left: 90 },
      },
      blocks: everything.map((p) => ({ kind: 'paragraph', ...p })),
      header: [],
      footer: [],
      notes: [],
    });
    const read = docFromDocx(written.docx(DOC));
    using again = Workbook.fromDoc(DOC, 'Memo', read.doc);
    expect(again.doc(DOC)).toEqual(written.doc(DOC));
    expect(Object.values(read.leftOut).every((n) => n === 0)).toBe(true);
  });
});
