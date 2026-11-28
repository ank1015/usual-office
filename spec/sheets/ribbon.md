# Sheets workbook ribbon

The workbook editor has a compact command ribbon and a distinct Usual Office visual design.
The mock is `spec/mocks/workbook-ribbon.html`.

### SHEETS-RIBBON-001: Ribbon and editor chrome

The top row holds the Usual Office workspace link, file name, and saving status on the left.
The right of that row is empty. Below it, the command tabs are Home, Insert, Page Layout,
Formulas, and Data, in order. Home opens first. Selecting a tab shows that tab's command
groups while preserving the active cell. Arrow keys move among the command tabs. A
collapse button hides the command groups but keeps the command tabs available. Choosing a
tab when collapsed opens its commands again. Horizontal ribbon overflow can be scrolled.

The formula bar is below the ribbon, with the Name box, edit actions, and the focused cell
input. The grid takes the remaining space. Its headers, independent scrolling, frozen
panes, zoom, resizing, menus, and keyboard interactions continue to work. The Name box can
grow the grid to reach any supported address without rendering the intervening cells. The sheet strip
has previous and next sheet navigation, Add sheet, All sheets, and the sheet tabs. Below
it, the status bar has selection information and zoom controls. The page itself does not
scroll. Style uses the Usual Office logo, Inter, an indigo accent, and warm neutral surfaces.
Controls include clear focus and pressed states. Motion honors reduced-motion preferences.

### SHEETS-RIBBON-002: Home

Home keeps history, clipboard, number, font, alignment, formatting, and editing commands.
The selection can use cell styles, conditional formatting, numeric formats, format clearing,
and common insert, delete, filter, find, and sort actions. Operations from Home use the
editor's existing undo and save path. Existing quick access to charts, links, comments,
tables, and functions stays available.

### SHEETS-RIBBON-003: Insert

Insert exposes tables, pivot tables, pictures from the device, shapes, text boxes, cell
checkboxes, charts, slicers, links, and comments. Default objects use the current selection
and sheet. Dialogs let the person choose a chart or shape preset, a picture's placement,
and basic pivot and slicer settings. The grid renders placed objects and calculated reports.
Remote image providers and Microsoft Forms need external services.

### SHEETS-RIBBON-004: Page Layout

Page Layout exposes the saved Page Setup, Print Area, Breaks, and Sheet Right-to-Left actions.
Print area can set, add, or clear areas. Breaks can add, remove, or reset user-set page breaks.
Page Setup lets the person edit the current sheet's persisted paper, orientation, margins,
scaling, output marks, and centering. The print preview uses the saved areas, breaks, and
settings when printing the current sheet, workbook, or selection. Changing sheet direction
reverses the visual column order while cell addresses stay the same.

### SHEETS-RIBBON-005: Formulas

Formulas exposes a searchable Insert Function dialog, AutoSum, the engine's function
categories, Name Manager, Show Formulas, the three calculation modes, Calculate Workbook,
and Calculate Sheet. Choosing a function starts editing it in the active cell. Name Manager
lists, creates, edits, and removes workbook names. The calculation mode persists.

### SHEETS-RIBBON-006: Data

Data exposes ascending and descending sort, Custom Sort, Filter/Clear/Reapply, validation,
Split Text to Columns, Flash Fill, Remove Duplicates, and row and column outlines. Custom Sort
takes multiple keys, direction, case, and appearance ordering. Validation shows the entry
prompt and warning when applicable. Split and duplicate cleanup show a preview before applying
the changes. The group and ungroup menus operate on the selected rows or columns, and groups
can be opened and closed. External queries, linked workbooks and live data types need
connection services.

### SHEETS-RIBBON-007: Selection colors

The selected cells and their row and column headers share the ribbon's soft purple accent.
The selection border and active cell outline use the ribbon's stronger purple accent.
