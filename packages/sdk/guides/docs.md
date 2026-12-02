# Writing a document

A document is a tab of the workbook that is text in paragraphs, laid out on Letter pages as Word lays it out: a memo, a report, a plan, notes. Make one when the work is prose; keep numbers in sheets.

```js
const doc = wb.addDoc('Launch plan', { markdown }); // a new one, written from Markdown
const memo = wb.doc('Memo'); // one that is there
return memo.describe(); // start here: its words, headings and first paragraphs
```

Write it as Markdown, and change it as Markdown or a paragraph at a time:

- `doc.markdown` reads it all; `doc.setMarkdown(md)` writes it all. Paragraphs written as they were stay as they are (with their comments and what Markdown cannot say, as a centred line or a colour), so read it, change the text, and write it back.
- `doc.insertMarkdown(md, { after: paragraph })` (or `before`, or at the end) adds paragraphs; `doc.appendParagraph(text, { style })` one.
- `doc.find(text)` gives text ranges to `replace`, `setFormat` or `delete`; `doc.replace(text, replacement, { all: true })` replaces each.
- A paragraph: `text`, `style`, `list`, `runs`; `setText`, `insertText(at, text, marks)`, `appendText`, `setStyle('Heading 2')`, `setFormat({ align: 'center' })`, `formatText(from, to, { bold: true })`, `insertParagraphAfter(text)`, `delete()`.

A paragraph is one line of text: it has no line breaks. A new line is a new paragraph.

## Markdown, as a document has it

| Markdown                                       | In the document                                     |
| ---------------------------------------------- | --------------------------------------------------- |
| `# …` to `###### …`                            | Heading 1 to Heading 6                              |
| A paragraph (lines together, then a blank one) | Normal; its lines are joined by a space             |
| `- …`, `* …`, `+ …`; `1. …`, `1) …`            | A bulleted or numbered list; indented, a level down |
| `> …`                                          | Quote                                               |
| `**bold**`, `*italic*`, `~~strike~~`           | Bold, italic, strikethrough                         |
| `<u>underlined</u>`, `` `code` ``              | Underlined; code in Consolas                        |
| `[text](url)`                                  | The text (links come later)                         |
| ` ``` ` fenced code                            | A No Spacing paragraph per line, in Consolas        |
| `---`, pictures, tables                        | Left out (page breaks, pictures, tables come later) |
| `\*`                                           | The character itself                                |

**Title, Subtitle and No Spacing have no Markdown.** They read as plain paragraphs, and stay as they are when `setMarkdown` writes the same text; set them on a paragraph: `doc.paragraph(0).setStyle('Title')`. Empty paragraphs are not in `markdown` either.

## A document that looks finished

- **Title and Subtitle at the top.** The first paragraph is the document's name, styled `Title`; under it a `Subtitle` with what it is, for whom or when ("Q3 review · Prepared for the board · March 2027"). Then the body.
- **Structure with headings.** `Heading 1` for each part, `Heading 2` inside one; rarely deeper. Start each part with a heading, in order: never a Heading 3 straight under a Heading 1. A heading is a few words, no full stop.
- **No fake headings.** A bold line is not a heading: people's navigation, a table of contents and readers of the file see only real ones. Make it a heading (`## Risks`), and keep bold for a few words inside a sentence that must not be missed.
- **Short paragraphs.** One idea each, three to five sentences at most. The first sentence says the point.
- **Lists for lists.** Steps in order are numbered; items in no order are bullets. Each item a line or two, all written the same way (all verbs, or all nouns), with no full stops on fragments. A list of one is a sentence.
- **Spacing comes from the styles.** Each style has its space before and after: never put empty paragraphs between paragraphs or around headings, and never spaces to indent; nest a list item by its level.
- **Consistent styles.** Use the styles for what they are (Quote for a quotation, not for a note); don't set fonts, sizes or colours on whole paragraphs. One emphasis: bold for what must not be missed, italic for a term or a title.
- **Numbers from the sheets.** Quote a figure as the workbook has it, with its unit and format ("$1.2M", "31%"); a table of data belongs in a sheet, said in a sentence here.

## Worked example

```js
const wb = await workbooks.open(link);
const total = wb.range('Summary!B2').text[0][0];
const doc = wb.addDoc('Q3 review', {
  markdown: `Q3 review

Sales and costs, July to September 2027

## Summary

Sales were **${total}**, ahead of plan for the second quarter running. Costs held flat.

## What went well

- The EU launch, two weeks early
- Renewals at 94%

## Next quarter

1. Hire two account managers
2. Open the APAC price list
3. Review the costs of support

> We grew without adding cost. — Ada, finance`,
});
doc.paragraph(0).setStyle('Title');
doc.paragraph(1).setStyle('Subtitle');
return doc.describe();
```

Later changes go to the paragraph, or to the text found:

```js
const doc = wb.doc('Q3 review');
doc.replace('two weeks early', 'three weeks early');
const next = doc.paragraphs.find((p) => p.text === 'Next quarter');
doc.insertMarkdown('Each of these has an owner and a date in the Plan sheet.', { after: next });
const [first] = doc.find('94%');
first.setFormat({ bold: true });
```

Read back what you made (`doc.markdown`, or `describe()`), then tell the person what you wrote and where.
