# Agents: documents

How an agent's script reads and writes a document (decision 0029, phase 2 of
`docs/plans/docs.md`), through the scripts' API (`packages/sdk/api.d.ts`: `Doc`, `Paragraph`,
`TextRange`), and what people see of it. A place in a document is a paragraph's ID and an
offset in its text (UTF-16, as JavaScript counts), as the engine has it (`spec/docs/engine.md`).

## Documents in a workbook

### AGENTS-DOCS-001: Finding and adding one

`wb.docs` gives the workbook's documents; `wb.doc(nameOrId)` one, by its name in any case or its
ID; `wb.tab()` and `wb.tabs` give a document as a `Doc`. `wb.doc` of a sheet or page throws
(`"Data" is a sheet, not a document. workbook.sheet("Data") gives it.`), and `wb.sheet` and
`wb.page` of a document throw saying it is a document and that `workbook.doc(…)` gives it.
`wb.addDoc(name, { markdown?, at? })` adds one, last or at `at`: written from `markdown`
(AGENTS-DOCS-003), or one empty Normal paragraph.

### AGENTS-DOCS-002: Reading it

- `doc.paragraphs`, in order, and `doc.paragraph(idOrIndex)` (throws, saying how many there are,
  when there is none). A paragraph has its `id`, `index`, `text`, `style`, `list` (or null),
  `label` (what a list paragraph shows, or null), `runs` (its text in pieces by their marks, as
  the engine's), and `markdown` (it alone, as Markdown, a list item unindented with its
  number).
- A paragraph's `align`, `indentLeft`, `indentRight`, `indentFirst`, `spaceBefore`,
  `spaceAfter` and `lineSpacing` are as it shows them: what it sets, else its list's indents
  (DOCS-MODEL-003), else its style's.
- `doc.text`: its paragraphs' text joined by `\n`. `doc.markdown`: all of it as Markdown.
  `doc.styles`: the engine's styles with their looks (`Workbook.docStyles()`).
- A paragraph's handle names it by its ID: one taken out reads as not there any more, saying so.

### AGENTS-DOCS-003: Markdown

What Markdown makes, and how a document is read as it (each the other's inverse for what
Markdown can say):

- `#` to `######`: Heading 1 to 6. `> `: Quote (lines of one quote are one paragraph). `-`, `*`,
  `+`: a bullet; `1.` a number, `1)` a number in the format `1)`; an item indented under another
  is a level down (levels 0 to 8). Other lines: a Normal paragraph, the lines of one joined by a
  space (a paragraph has no line breaks), a hard line break too.
- `**bold**` (or `__bold__`), `*italic*` (or `_italic_`, not inside a word), `~~strike~~`,
  `<u>underline</u>`, `` `code` `` (the font Consolas). `[text](url)` is its text;
  `![alt](src)` and a line of only `---`, `***` or `___` are left out. A fenced code block is a
  No Spacing paragraph per line, in Consolas. `\` before punctuation is that character.
- Read as Markdown: Title, Subtitle and No Spacing paragraphs are plain paragraphs; empty
  paragraphs are left out; list items are on lines next to each other, numbered as the document
  numbers them, each level indented under its parent's text; text that Markdown would read
  otherwise is escaped; spaces at the ends of marked text are written outside the marks. Marks
  and settings Markdown has not (colour, size, alignment…) are not written.

### AGENTS-DOCS-004: Writing it whole as Markdown

`doc.setMarkdown(md)` makes the document what `md` writes (one empty paragraph when it writes
none). A paragraph whose Markdown is the same as it was is left as it is: its ID, style and all
it sets. Between those, a paragraph is paired, in order, with an old one whose text shares at
least half of it (by words), and keeps that one's ID: its text is changed word by word, its
Markdown marks set, its list as written, and its style as written unless both are plain (Normal,
Title, Subtitle, No Spacing). The others are put in with new IDs, and the old ones left are taken
out. This is sent as those paragraph operations; when they do not make what was written, as
`setDoc` with the same IDs. The same Markdown changes nothing.

### AGENTS-DOCS-005: Adding paragraphs

- `doc.insertMarkdown(md, { after?, before? })` puts the paragraphs `md` writes after a
  paragraph (its handle, ID or index), before one, or at the end, and gives them.
- `doc.appendParagraph(text, { style? })` puts one at the end, Normal unless a style is given.
- `paragraph.insertParagraphAfter(text, { style? })` is Enter at its end, then typing: the new
  paragraph has its style (or the style's next: after a heading, Normal) and its list; with
  `style`, that style and nothing else.
- In a document of one empty paragraph (as made), `insertMarkdown` and `appendParagraph` put
  theirs in its place.

### AGENTS-DOCS-006: Editing a paragraph

- `setText(text)`: its text, as the edits word by word that make it; what is kept keeps its
  marks, and text typed over text taken out has that text's marks.
- `insertText(at, text, marks?)`, `appendText(text, marks?)`: with `marks` the text has those
  and no others; without, those of the text before it.
- `setStyle(name)` (any case; `paragraph.style = name` too), `setFormat({ align, indentLeft,
indentRight, indentFirst, spaceBefore, spaceAfter, lineSpacing, list })`, and
  `formatText(from, to, marks)`: each sets only what is given, `null` taking it out.
- `delete()` takes it out; the last paragraph left is emptied and made Normal instead.
- `range(from?, to?)` gives a text range of it (AGENTS-DOCS-007), from its start and to its end
  when not given.
- Refused, saying why: text with a line break or tab, an offset past the paragraph's end, a
  style or mark not there (naming those there; `strikethrough` is `strike`), and a member a
  handle has not (`Paragraph has no getText. Did you mean text (a property)?`).

### AGENTS-DOCS-007: Finding and replacing

- `doc.find(text, { matchCase?, wholeWord? })` gives text ranges where `text` is, in any case
  unless `matchCase`, only as a whole word with `wholeWord`; at most 1000. A text range has its
  `paragraph`, `from`, `to` and `text`, and `setFormat(marks)`, `replace(text)` (with the marks of
  what was there) and `delete()`. A range whose text is no longer where it was found is refused,
  saying to find it again.
- `doc.replace(text, replacement, { all?, matchCase?, wholeWord? })` replaces it, each
  replacement with the marks of what it replaces, and gives how many; when it is there more
  than once without `all`, it is refused, saying how many times.

### AGENTS-DOCS-008: Describing one

`doc.describe()`, and each document in `wb.describe()`: `{ name, kind: 'doc', hidden,
paragraphs, words, outline, first }`: its words counted as the status bar counts them, its
Title and headings (`{ index, style, text }`, the first 50), and its first five paragraphs with
text, as Markdown, each cut at 160 characters.

### AGENTS-DOCS-009: A page reads a document

A page's `workbook.doc(name)` reads a document: `text`, `markdown`, and `paragraphs` (each
`{ id, index, text, style, list, label, runs, markdown }`), each read a promise. A page changes
no document: any other member throws, saying what a page may read.

## People see it

### AGENTS-DOCS-010: Where the agent is

When a script's change to a document is placed, those with the file open see the agent there
(as decision 0018 shows it in a sheet): its presence names the document, its cells A1, and its
`text`, `{ anchor, focus }`: where its last operation on the document wrote (after text it typed,
where it took text out, around text it formatted, at the end of a paragraph it set or put in),
in the document as the change left it.

### AGENTS-DOCS-011: Through run

A script's changes to documents are sent with its others as the workbook's one change (AGENTS-RUN-004),
said in `run`'s `workbooks`; `workbooks.list` gives a document's tab as `{ name, kind: 'doc' }`.

### AGENTS-DOCS-012: Help

`help('docs')` is `packages/sdk/guides/docs.md`: how to write a document that looks finished,
with a worked example. `run`'s description lists documents' API in brief, and the server's
instructions name documents.
