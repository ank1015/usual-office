# Sheets: the document model

Everything a spreadsheet keeps besides its cells' inputs, as Google Sheets keeps it: each cell's
format, borders, merged cells, row and column sizes, hidden and frozen rows and columns, and each
sheet's colour, visibility and place. This change is the engine's part: the operations that set
them, what reads them back, and the file that keeps them. The toolbar and the grid that use them
are later changes; until then the app shows none of it.

Stored data: file format

Everything here is through `@usual-office/core`: operations are `Workbook.apply(op)`, as today,
and refused ones change nothing and throw a `CoreError`. A **range** is
`{ startRow, startCol, endRow, endCol }`, from 0, both ends included, start not after end, inside
the engine's limits of 1,048,576 rows and 16,384 columns (`out_of_bounds` otherwise); it may go
past the sheet's size (SHEETS-MODEL-004 says what that does). The same holds for every `start` and `end` below: rows or
columns from 0, both included, `start` not after `end`. Colours everywhere (text, fill, borders,
tabs) are `#rrggbb`, taken in either case and read back in lowercase; any other colour is
refused with `invalid_format`.

### SHEETS-MODEL-001: Cell formats

A cell's format has these attributes, each one set or not:

| Attribute                                      | Values                                                                                                                                                                                                                                                                 |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `numberFormat`                                 | `{ kind, pattern? }`, `kind` one of `automatic`, `number`, `percent`, `scientific`, `accounting`, `financial`, `currency`, `currencyRounded`, `date`, `time`, `dateTime`, `duration`, `text`, `custom`; `pattern` a Sheets number format pattern (needed for `custom`) |
| `fontFamily`                                   | a font's name                                                                                                                                                                                                                                                          |
| `fontSize`                                     | in points, 1 to 400                                                                                                                                                                                                                                                    |
| `bold`, `italic`, `strikethrough`, `underline` | `true` or `false`                                                                                                                                                                                                                                                      |
| `textColor`, `fillColor`                       | `#rrggbb` (taken in either case, kept and read back in lowercase)                                                                                                                                                                                                      |
| `horizontalAlign`                              | `left`, `center`, `right`                                                                                                                                                                                                                                              |
| `verticalAlign`                                | `top`, `middle`, `bottom`                                                                                                                                                                                                                                              |
| `wrap`                                         | `overflow`, `wrap`, `clip`                                                                                                                                                                                                                                             |
| `rotation`                                     | degrees from -90 to 90, or `vertical` (letters stacked)                                                                                                                                                                                                                |

- `{ type: 'setFormat', sheet, range, format }` sets the attributes `format` has, on every cell
  of the range, and leaves the others as they were. An attribute given as `null` is unset.
- `{ type: 'clearFormat', sheet, range }` unsets every attribute of every cell of the range.
- `workbook.format(sheet, row, col)` is a cell's format: only its set attributes (`{}` for none).
  `workbook.formats(sheet)` lists `{ row, col, format }` for every cell with an attribute set, in
  row and then column order.
- A value out of its bounds (a size of 0, a colour that is not `#rrggbb`, a rotation of 100) is
  refused with `invalid_format`. A number format's `pattern` is kept as it is given: its syntax
  is not checked here (it is when number formats are shown, a later change).

Formats are kept whether or not the cell has an input, and setting a cell's input leaves its
format as it was.

### SHEETS-MODEL-002: Borders

Borders are on the lines between cells. A border is `{ style, color }`, `style` one of `solid`,
`solidMedium`, `solidThick`, `dashed`, `dotted`, `double`, and `color` `#rrggbb`.

`{ type: 'setBorders', sheet, range, borders }` sets, for the range, any of `top`, `bottom`,
`left`, `right` (its outer lines) and `innerHorizontal`, `innerVertical` (the lines inside it) to
a border, or `null` for none; lines not given are left as they were.

`workbook.borders(sheet)` is `{ horizontal, vertical }`: the horizontal lines that have a border,
each `{ row, col, border }` for the line above row `row` in column `col` (row 0's is the sheet's
top; the line below the last row of a range ending at row 4 is at row 5); and the vertical ones,
each `{ row, col, border }` for the line left of column `col` in row `row`. Both in row, then
column order. So the bottom of A1 and the top of A2 are one line, `{ row: 1, col: 0 }`.

### SHEETS-MODEL-003: Merged cells

- `{ type: 'merge', sheet, range, how }` merges the range: `how` is `all` (one merged cell),
  `horizontally` (one per row of the range) or `vertically` (one per column). Only the top-left
  cell of each merged cell keeps its input; the others' inputs are removed (as Google Sheets
  warns). Overlap is checked against the requested range as a whole: a range that partly overlaps
  an existing merge is refused (`invalid_merge`); existing merges the range contains whole are
  replaced by the merges it makes (so merging A1:B2 horizontally, where A1:B2 was merged, gives
  A1:B1 and A2:B2). A range inside one existing merge does nothing. A merge of one cell (a
  one-cell range, or a one-cell piece of a horizontal or vertical merge) is no merge, and is left
  out.
- `{ type: 'unmerge', sheet, range }` undoes every merge that touches the range; their top-left
  cells keep their inputs.
- `workbook.merges(sheet)` lists the merged ranges, in row and then column order of their
  top-left cells.
- Setting the input of a merged cell that is not its top-left is refused (`invalid_merge`).

### SHEETS-MODEL-004: Rows and columns

- `{ type: 'setColumnWidth', sheet, start, end, width }` and
  `{ type: 'setRowHeight', sheet, start, end, height }` set columns `start` to `end`'s width, and
  rows' height, in whole pixels, from 2 to 2000 (others refused with `out_of_bounds`). Without one, a column is 100 pixels wide and a row 21
  high, as in Google Sheets.
- `{ type: 'hideColumns' | 'showColumns' | 'hideRows' | 'showRows', sheet, start, end }` hide and
  show them.
- `{ type: 'freeze', sheet, rows, columns }` freezes the first `rows` rows and `columns` columns
  (0 for none; at most 100 of each, and at most the sheet's rows or columns: more is refused
  with `out_of_bounds`).
- A sheet has a size: how many rows and columns it has, 1000 and 26 when it is made, as in Google
  Sheets. `{ type: 'setSheetSize', sheet, rows, columns }` sets it (from 1 to the engine's limits:
  1,048,576 rows and 16,384 columns; others `out_of_bounds`).
- An operation that sets something past the size grows the size just enough to take it in: an
  input that is not empty, a format attribute that is not `null`, a border that is not `null`, a
  merge, a column's width or a row's height, hiding rows or columns. An operation that would only
  clear something there (an empty input, `clearFormat`, a `null` attribute or border, `unmerge`,
  showing rows or columns) is done where the sheet is, changes nothing past it, and leaves the
  size as it is.
- Making the size smaller removes what is past it: inputs, formats, row and column sizes, hidden
  rows and columns. A merge partly past it is cut to the part left, and removed when the part
  left is one cell. A border line is kept when it is on an edge of a cell that is left: shrunk to
  10 rows, the line between rows 10 and 11 is kept, as the bottom edge of row 10, and the line
  below row 11 is removed. Frozen rows and columns become at most the new size.
- `workbook.layout(sheet)` is `{ rowCount, columnCount, columns, rows, frozenRows, frozenColumns }`: `columns` lists
  `{ col, width?, hidden? }` for each column with a width set or hidden, `rows` the same for rows
  (`{ row, height?, hidden? }`), each in order; what is not set is left out.

### SHEETS-MODEL-005: Sheets

`workbook.sheets()` lists each sheet as `{ id, name, color, hidden }`: `color` its tab's colour
(`#rrggbb`, or `null`), `hidden` whether it is hidden.

- `{ type: 'setSheetColor', sheet, color }` sets it, `null` for none.
- `{ type: 'hideSheet' | 'showSheet', sheet }`. The last sheet that is not hidden cannot be
  hidden (`last_visible_sheet`).
- `{ type: 'moveSheet', sheet, to }` moves it to place `to` among the sheets (0 is first), the
  others keeping their order; a place past the last is refused (`out_of_bounds`).
- The last sheet that is not hidden cannot be removed either (`last_visible_sheet`), even while
  hidden ones remain: a workbook always has a sheet to show.
- `{ type: 'duplicateSheet', sheet, id }` adds a copy right after it, with the given ID, named
  `Copy of <name>`, or `Copy of <name> 2`, `3`, … with the smallest number no sheet's name has
  (compared without case). A name is at most 31 characters (SHEETS-TABS-004): where the copy's
  would be longer, `<name>` is cut from its end until the whole name, number included, is 31
  characters. `Copy of ` is 8 characters, so a 31-character name keeps its first 23 characters,
  and its first 21 before ` 2`. When what is left of `<name>` would then end with an apostrophe
  (a name may not, SHEETS-TABS-004), it is cut one more character at a time until it does not. The copy has everything the sheet has: inputs, formats, borders,
  merges, sizes, hidden and frozen rows and columns, colour; it is not hidden.

### SHEETS-MODEL-006: Kept

A workbook's file keeps all of it, and a file comes back the same. This is a new version of the
file (`crates/core/src/file.rs`'s rules): every earlier version still opens, with no formats,
borders, merges, sizes or colours, and every sheet shown.
