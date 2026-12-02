import { expect, test } from 'vitest';

import { bookOf, metaOf, scriptWorld } from '../../packages/sdk/test/harness.ts';

function world() {
  const book = bookOf({ Data: [['Total', 47]] });
  const { run, ops } = scriptWorld([{ meta: metaOf('book', 'Book'), book }]);
  return { book, run, ops };
}

const open = "const wb = await workbooks.open('book');";

test('[AGENTS-DOCS-013] Markdown writes blocks in order and keeps an unchanged table', async () => {
  const { book, run } = world();
  const md =
    '# Report\n\n[TOC]\n\n| A | B |\n| --- | ---: |\n| x | 1 |\n\n\\pagebreak\n\n## Details';
  const id = (await run(
    `${open} return wb.addDoc('Report', { markdown: ${JSON.stringify(md)} }).id;`,
  )) as string;
  const before = book.doc(id).blocks;
  expect(before.map((b) => b.kind)).toEqual(['paragraph', 'toc', 'table', 'paragraph']);
  const table = before[2];
  expect(table).toMatchObject({
    kind: 'table',
    rows: [{ header: true }, { cells: expect.any(Array) }],
  });
  if (table?.kind !== 'table') throw new Error('Expected a table');
  expect(before[3]).toMatchObject({ pageBreakBefore: true });
  book.apply({
    type: 'setTable',
    sheet: id,
    table: table.id,
    settings: { style: 'Plain Table 1', columns: [91, 53] },
  });
  const styled = book.doc(id).blocks[2];
  await run(
    `${open} const doc = wb.doc('Report'); doc.setMarkdown(doc.markdown.replace('Details', 'More details'));`,
  );
  expect(book.doc(id).blocks[2]).toEqual(styled);
});

test('[AGENTS-DOCS-014] links and both kinds of notes read and write as Markdown', async () => {
  const { book, run, ops } = world();
  const md =
    '[Evidence](https://example.com)[^a] and more[^end-b].\n\n[^a]: **First**\n\n[^end-b]: Last';
  const id = (await run(
    `${open} return wb.addDoc('Report', { markdown: ${JSON.stringify(md)} }).id;`,
  )) as string;
  const saved = book.doc(id);
  expect(saved.notes?.map((note) => [note.kind, note.label])).toEqual([
    ['foot', '1'],
    ['end', 'i'],
  ]);
  const count = ops('book').length;
  expect(
    await run(`${open}
    const doc = wb.doc('Report'); const md = doc.markdown; doc.setMarkdown(md); return md;`),
  ).toBe(
    '[Evidence](https://example.com)[^1] and more[^end-i].\n\n[^1]: **First**\n\n[^end-i]: Last',
  );
  expect(ops('book')).toHaveLength(count);
});

test('[AGENTS-DOCS-015] page setup is partial and the footer has live fields', async () => {
  const { book, run } = world();
  const page = (await run(`${open}
    const doc = wb.addDoc('Report');
    doc.setPage({ size: 'A4', orientation: 'landscape', margins: { left: 48 }, color: '#EEEEEE' });
    doc.setHeader('**Quarterly review**');
    doc.setFooter('Page {page} of {pages}');
    return { id: doc.id, page: doc.page, header: doc.header, footer: doc.footer };`)) as {
    id: string;
  };
  expect(page).toMatchObject({
    page: {
      size: 'A4',
      orientation: 'landscape',
      margins: { top: 72, left: 48 },
      color: '#EEEEEE',
    },
    header: '**Quarterly review**',
    footer: 'Page {page} of {pages}',
  });
  const { width, height } = book.doc(page.id).page;
  expect(width).toBeGreaterThan(height);
  expect(book.doc(page.id).footer?.[0]?.runs?.map((r) => r.object?.kind)).toEqual([
    undefined,
    'page',
    undefined,
    'pages',
  ]);
});

test('[AGENTS-DOCS-016] a table handle can write cells and change its grid', async () => {
  const { run } = world();
  expect(
    await run(`${open}
    const doc = wb.addDoc('Report');
    const table = doc.insertTable([['Name', 'Status'], ['Launch', 'Draft']], {
      header: true, style: 'Grid Table 4 - Accent 1', widths: [144, 72]
    });
    table.insertRows(2);
    table.setCellText(2, 0, 'Review');
    table.insertColumns(1);
    table.setCellText(2, 1, 'Done');
    table.removeColumns(2);
    table.removeRows(1);
    return [doc.tables[0].id === table.id, table.rows, table.style, table.widths];
  `),
  ).toEqual([
    true,
    [
      ['Name', ''],
      ['Review', 'Done'],
    ],
    'Grid Table 4 - Accent 1',
    [144, 144],
  ]);
});

test('[AGENTS-DOCS-017] a paragraph links text and shows a sheet value live', async () => {
  const { run } = world();
  expect(
    await run(`${open}
    const doc = wb.addDoc('Report', { markdown: 'Total: ' });
    const p = doc.paragraph(0);
    p.appendText(' ');
    p.setLink(0, 5, 'https://example.com');
    p.insertCellValue(p.text.length, 'Data!B1');
    const first = doc.markdown;
    wb.range('Data!B1').setValues(52);
    return [first, doc.markdown, p.runs.at(-1).object.ref];
  `),
  ).toEqual(['[Total](https://example.com): 47', '[Total](https://example.com): 52', 'Data!B1']);
});
