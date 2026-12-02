# Writing a document

Use a document for a memo, report or plan. Give it a title and subtitle, use headings in
order, and keep figures that need to stay current in a sheet.

```js
const wb = await workbooks.open(link);
const doc = wb.addDoc('Quarterly review', {
  markdown: `Quarterly review

Prepared for the board · September 2027

[TOC]

# Results

Renewals rose to **94%**.[^source] Read the [release notes](https://example.com/releases).

| Region | Renewals |
| --- | ---: |
| EU | 94% |
| APAC | 91% |

\\pagebreak

# Next quarter

1. Open the APAC price list.
2. Review support costs.

[^source]: Renewal figures come from the September close.`,
});
doc.paragraph(0).setStyle('Title');
doc.paragraph(1).setStyle('Subtitle');
doc.setPage({ size: 'A4', margins: { top: 54, bottom: 54 } });
doc.setHeader('**Finance** · Quarterly review');
doc.setFooter('Page {page} of {pages}');
return doc.describe();
```

## Read and revise

- `doc.markdown` reads the body. `doc.setMarkdown(md)` writes it back. Blocks that read the
  same keep their IDs and settings, including paragraph formatting, table styles and widths.
  `doc.insertMarkdown(md, { after: paragraph })` adds blocks and gives you its new paragraphs.
- `doc.paragraph(0)` finds a body paragraph by index. Use `setStyle('Heading 2')`,
  `setFormat({ align: 'center' })`, or `setLink(from, to, url)`. Pass `null` to clear the link.
  `doc.find('94%')` gives ranges to format or replace. `doc.replace(old, next, { all: true })`
  replaces every match.
- `doc.tables[0].rows` reads the first table. `doc.tables[0].setCellText(1, 1, '95%')`
  edits the second row and column. Use `insertRows`, `removeRows`, `insertColumns` and
  `removeColumns` with a zero-based index and optional count.
- Use `doc.insertTable(rows, options)` with a grid like `[['Item', 'Status'], ['Review', 'Done']]`.
  Options include `header: true`, `style: 'Grid Table 4 - Accent 1'` and `widths: [180, 100]`
  in points.
- `const p = doc.appendParagraph('Sales to date: ')` followed by
  `p.insertCellValue(p.text.length, 'Summary!B2')` keeps the figure live. Markdown reads
  its current formatted value. Each inline object takes one character in paragraph offsets.
- `doc.page` reads size, orientation, margins and color. `setPage` changes only what you give.
  Sizes are `'Letter'`, `'Legal'`, `'A4'` or portrait dimensions `{ width, height }` in points.
  Set `orientation: 'landscape'` for a wide page. Read repeating parts as `doc.header` and
  `doc.footer`; set either to empty Markdown to clear it.

## Markdown details

- Write headings with `#` through `######`, lists with `-` or `1.`, and quotes with `>`.
  Start a new paragraph with a blank line. Use `**bold**`, `*italic*`, `~~strike~~`,
  `<u>underline</u>` and backticks for inline code.
- Use `[TOC]` on its own line for live contents and `\pagebreak` on its own line before the
  next page. Double the backslash in a JavaScript string, as in the example.
- Put footnote definitions after the body. Use `[^end-source]` and `[^end-source]: …` for
  endnotes. Indent additional note paragraphs by four spaces.
- Pictures read as `![alt](picture:…)`. Keep the local reference when editing the same
  document. Use `{page}` and `{pages}` in repeating parts, or escape the opening brace for
  literal text. In the body, Markdown shows page fields counting explicit breaks.
