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
the sheet (`out_of_bounds` otherwise).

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
  refused with `invalid_format`.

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
  warns). A merge that partly overlaps an existing one is refused (`invalid_merge`); one that
  contains existing ones whole takes their place. A one-cell merge does nothing.
- `{ type: 'unmerge', sheet, range }` undoes every merge that touches the range; their top-left
  cells keep their inputs.
- `workbook.merges(sheet)` lists the merged ranges, in row and then column order of their
  top-left cells.
- Setting the input of a merged cell that is not its top-left is refused (`invalid_merge`).

### SHEETS-MODEL-004: Rows and columns

- `{ type: 'setColumnWidth', sheet, start, end, width }` and
  `{ type: 'setRowHeight', sheet, start, end, height }` set columns `start` to `end`'s width, and
  rows' height, in pixels, from 2 to 2000 (others refused with `out_of_bounds`). Without one, a column is 100 pixels wide and a row 21
  high, as in Google Sheets.
- `{ type: 'hideColumns' | 'showColumns' | 'hideRows' | 'showRows', sheet, start, end }` hide and
  show them.
- `{ type: 'freeze', sheet, rows, columns }` freezes the first `rows` rows and `columns` columns
  (0 for none, at most 100 of each: more is refused with `out_of_bounds`).
- `workbook.layout(sheet)` is `{ columns, rows, frozenRows, frozenColumns }`: `columns` lists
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
- `{ type: 'duplicateSheet', sheet, id }` adds a copy right after it, with the given ID, named
  `Copy of <name>`, or `Copy of <name> 2`, `3`, … with the smallest number no sheet's name has
  (compared without case). The copy has everything the sheet has: inputs, formats, borders,
  merges, sizes, hidden and frozen rows and columns, colour; it is not hidden.

### SHEETS-MODEL-006: Kept

A workbook's file keeps all of it, and a file comes back the same. This is a new version of the
file (`crates/core/src/file.rs`'s rules): every earlier version still opens, with no formats,
borders, merges, sizes or colours, and every sheet shown.
