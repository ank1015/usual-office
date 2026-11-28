# Sheets: the grid

The grid of a sheet as Google Sheets has it: as many rows and columns as the sheet has, drawn
only where they are in view, ranges selected with the mouse and the keyboard, moving as Sheets
moves, and the name box. The mock is `spec/mocks/sheet-editor.html`, frame 1 (a range selected).
A sheet's size and its rows' and columns' sizes are the workbook's (`spec/sheets/model.md`,
SHEETS-MODEL-004).

Not asked for here: showing formats, merges, hidden rows and columns, or frozen ones (each comes
with the change that makes it); resizing, inserting or deleting rows and columns; the selection's
summary; copying and pasting; the fill handle; names of other sheets in the name box.

Stored data: none (the sheet's size is the workbook's, saved as any change is).

Shortcuts are written with Ctrl; on a Mac, ⌘ does what Ctrl does.

### SHEETS-GRID-001: Rows and columns

The grid (`role="grid"`, named "Sheet") has a header (`role="columnheader"`) above each column,
named by its letters (`A`, …, `Z`, `AA`, …), and a header (`role="rowheader"`) before each row,
named by its number from 1. Each cell is a `gridcell` named by its address (`A1`). In the top-left
corner, above the row headers and before the column headers, is a button named "Select all".

A new sheet has 1000 rows and 26 columns (A to Z): the grid has as many as the sheet's size says.
Each column is as wide, and each row as tall, as the sheet's layout says: a new sheet's columns are
64 pixels wide and its rows 20 pixels tall, as Excel's.

The grid element is what scrolls, in both directions; the headers stay where they are as it does
(the column headers at its top, the row headers at its left). Only the cells in view, and at most 10 rows
and 10 columns around them, are in the page, whatever the sheet's size: with the default sizes
(64 × 20 pixels), that is never more than 2,500 cells in a window up to 1920 × 1080. A sheet of
100,000 rows scrolls as one of 1000 does.

### SHEETS-GRID-002: Adding rows

After the last row, inside the grid's scrolled area, are a button named "Add" and a text box named
"Rows to add", holding `1000`. "Add" adds that many rows at the sheet's end (the workbook's
`setSheetSize`), and the grid then has them. The text box takes a whole number from 1 to 100,000;
while it holds anything else, "Add" is disabled (`aria-disabled="true"`) and does nothing. The
engine's limit is 1,048,576 rows: "Add" adds as many as are asked for up to it (at 1,048,575 rows,
adding 1000 adds 1), and once the sheet has that many, "Add" is disabled whatever the box holds.

### SHEETS-GRID-003: The selection

The selection is one or more ranges, and one cell in it is the active cell: the one typing goes
into, whose input the "Cell input" box holds. Every cell of the selection is `aria-selected="true"`;
every other cell in the page is `aria-selected="false"`. A spreadsheet opens with A1 selected and
active.

The name box (SHEETS-CHROME-005) holds the last range of the selection: its address alone when it
is one cell (`B5`), otherwise its top-left and bottom-right cells (`B5:C8`; a whole column is
`B1:B1000`, for a sheet of 1000 rows).

### SHEETS-GRID-004: Selecting with the mouse

- Clicking a cell selects it alone, and makes it active.
- Dragging from a cell to another selects the range between them; the cell the drag started on
  is active.
- Shift-clicking a cell selects the range from the active cell to it; the active cell stays.
- Clicking a column header selects the whole column, and a row header the whole row; the
  column's first cell, or the row's, is active. Dragging across headers selects the columns or
  rows between; Shift-clicking a header selects from the active cell's column (or row) to it.
- "Select all" selects every cell of the sheet; A1 is active.
- Ctrl-clicking a cell, or Ctrl-dragging, adds a range to the selection, and the cell clicked is
  active; the ranges selected before stay selected.

### SHEETS-GRID-005: Moving with the keyboard

When the cell is not being edited:

- An arrow key moves the active cell one cell that way, and selects it alone. At the sheet's
  edge, it stays.
- Ctrl+arrow moves to the data's edge, as Sheets does. Going that way from the active cell: if
  the active cell and the next one both hold something, it moves to the last cell of that run of
  cells holding something (the one before the first empty cell, or the sheet's edge); otherwise
  it moves to the first cell holding something; if there is none, to the sheet's edge.
- Shift+arrow moves one edge of the last range by one cell, and the active cell stays. Shift+Up
  and Shift+Down move its far horizontal edge, Shift+Left and Shift+Right its far vertical edge.
  The far edge is the one the active cell is not on: the bottom when the active cell is on the
  top edge only, the top when it is on the bottom edge only, and the bottom when it is on both
  (a range one row high) or on neither (inside the range, as after Ctrl+A); the same for left
  and right, the right edge standing for the bottom. An edge that moves past the other makes it
  the far one (B2:C3 with B2 active: Shift+Up gives B2:C2, Shift+Up again B1:C2). At the sheet's
  edge it stays.
- Ctrl+Shift+arrow moves the far edge as Ctrl+arrow would move from the cell where that edge
  meets the active cell's column (for Up and Down) or row (for Left and Right).
- The selection always holds the active cell: when a moved edge ends on the other side of the
  active cell's row (or column), the other edge becomes the active cell's row (or column). So
  with B3 active in A1:Z1000 (after Ctrl+A), Ctrl+Shift+Up on an empty sheet gives A1:Z3.
- Home moves to column A of the active cell's row; Ctrl+Home to A1; Ctrl+End to the cell in the
  last row holding something and the last column holding something (A1 when nothing does).
- Page Down and Page Up: let N be the number of rows wholly in view before the key. The active
  cell moves down (or up) by N rows, stopping at the last (or first) row, and the grid scrolls so
  that the first row wholly in view is N rows further down (or up), as far as it can. Then, as
  after every move, the active cell is brought into view as the paragraph below says; where the
  two differ (rows of different heights, a tall last row), bringing the active cell into view
  wins.
- Ctrl+A selects every cell of the sheet; the active cell stays where it is.
- Shift+Space selects the whole rows of the last range, and Ctrl+Space its whole columns; the
  active cell stays.
- Delete or Backspace empties every cell of the selection, every range of it, as one change.

Enter, Tab, typing and Escape do what they did before (`spec/sheets/tabs.md` and the editor's own
tests): after Enter, the cell below is active and selected alone; after Tab, the cell to the right.

Each move keeps the active cell wholly in view: the grid scrolls as little as it can to show it.
A cell taller or wider than the view cannot be wholly in view: its top edge and left edge are
brought into view instead.

### SHEETS-GRID-006: The name box

The name box can now be typed into. Enter selects the cell or range typed (`C5`, `c5`, `B2:D4`,
`D4:B2`, which is the same range, `B:B` for the whole column, `3:3` for the whole row), makes its
top-left cell active, scrolls it into view, and gives the keyboard back to the cells. An address
beyond the current grid grows the required axes in one undoable step, up to row 1,048,576 and
column XFD. A whole row or column expands only the axis it names. Invalid input (such as
`ZZZ0`, `hello`, or a coordinate past those limits) keeps the existing selection and gives the
keyboard back to the cells. Escape
leaves the name box as it was and gives the keyboard back to the cells.
