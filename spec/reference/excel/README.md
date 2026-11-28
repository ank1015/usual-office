# Excel for the web: the reference for the workbook editor

The editor looks and works like Excel for the web (excel.cloud.microsoft) with its default
**simplified (single-line) ribbon**, at a 1512 × 806 window. The screenshots here are from it:
the `-full` one is 1:1 with CSS pixels; `-zoom2x` ones are 2× (halve their pixels).

We keep: the top bar's left part and its search box (not the right side: Buy Microsoft 365,
settings, account, Comments, Catch up, Editing, Share), the tabs **File, Home, Insert, Page
Layout, Formulas, Data** (not Share, Review, View, Help, Draw), each tab's ribbon, the formula
bar, the grid, the sheet bar and the status bar. Same sizes, same look, same theme.

## Measured (CSS pixels, window 1512 wide)

| Part           | Where                   | Notes                                                                                                                                                                                                                                                                   |
| -------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Top bar        | y 0–48                  | App launcher (waffle) at x≈23; app logo x≈70; file name "Book" x≈107 (15px); saved-to-cloud icon after it. Search box centred: x 531–981 (450 × 32), y 8–40, light grey fill, rounded ~4px, magnifier icon, placeholder "Search for tools, help, and more (Option + Q)" |
| Tab row        | y 48–80                 | Tabs as text (14px), ~12px apart; the selected one semibold with a 3px green underline the width of its text                                                                                                                                                            |
| Ribbon         | card x 8–1504, y 84–124 | White card, rounded ~8px, soft shadow, on the light grey page; controls 32px tall in one row, groups split by thin vertical dividers; ⋯ overflow menus; a ⌄ at its right end (ribbon options)                                                                           |
| Formula bar    | y 128–152               | Name box 8–131 (124 × 24) with ⌄; then a group with ✕ ✓ (disabled until editing) and fx ⌄; then the formula input to 1504 with a ⌄ expander at its right                                                                                                                |
| Column headers | y 166–186               | 20px tall; row headers 42px wide; columns 64px; centred letters, grey                                                                                                                                                                                                   |
| Rows           | 20px each               | Cells Calibri 11pt (the "Calibri (Body)" default)                                                                                                                                                                                                                       |
| Selection      |                         | Green 2px border, small square handle at its bottom-right; selected headers light-green with green text and a green line on their inner edge                                                                                                                            |
| Sheet bar      | y 752–780               | `‹ ›` (disabled when nothing to scroll), ☰ all sheets, tabs (active: bold, green underline), `+` add sheet                                                                                                                                                             |
| Status bar     | y 786–806               | Left "Workbook Statistics"; right: ⌄, keyboard, help, feedback icons (leave out what we can't do), `−` `100% ⌄` `+`, full screen                                                                                                                                        |

Sample colours from the screenshots (load them in a canvas and read pixels) rather than
guessing: Excel green (selection, tab underline, active sheet), the page grey, header grey,
gridline grey, hover greys.

## Each tab's ribbon, left to right (from the screenshots)

- **Home** (`01`, `02`, `03`, `20`, `21`): Undo ⌄ (redo in its menu) · Paste ⌄ (cut, copy, paste
  special) · Format Painter | Font family box ("Calibri (Body)") · Font size box (11) | Bold · Borders ⌄ ·
  Fill Color ⌄ · Font Color ⌄ · More Font Options ⋯ (Grow Font, Shrink Font, Italic Ctrl+I,
  Underline Ctrl+U, Strikethrough, Double Underline, More Font Styles) | Alignment ⌄ (horizontal,
  vertical, orientation, indent) · Wrap Text · Merge & Center ⌄ | Number Format box ("General") ·
  Accounting Number Format ⌄ ($€) · Decrease Decimal · Increase Decimal | Conditional Formatting ⌄ ·
  Cell Styles ⌄ · Format As Table ⌄ | Insert ⌄ · Format ⌄ | AutoSum Σ ⌄ · Sort & Filter ⌄ · Find &
  Select ⌄ | Add-ins (leave out) | ⋯ (Cells: Delete ▸; Editing: Clear ▸)
- **Insert** (`10`, `11`): PivotTable ⌄ · Table · Forms ⌄ (external: leave out) · Pictures ⌄ ·
  Shapes ⌄ · Checkbox | a gallery of chart buttons (column, line, scatter, pie, bar, column, combo…)
  with ⌄ for more | Slicer · Link · New Comment · Text Box
- **Page Layout** (`12`): Page Setup · Print Area ⌄ · Breaks ⌄ | Sheet Right-to-Left
- **Formulas** (`13`, `14`): Insert Function · AutoSum ⌄ · Financial ⌄ · Logical ⌄ · Text ⌄ · Date &
  Time ⌄ · Lookup & Reference ⌄ · Math & Trig ⌄ · More Functions ⌄ | Name Manager | Show Formulas |
  Calculation Options [Automatic ⌄] · Calculate Workbook · Calculate Sheet
- **Data** (`15`, `16`, `22`): Refresh All ⌄ · Queries & Connections | Sort Ascending · Sort Descending ·
  Custom Sort | Filter ⌄ | Data Validation · Split Text to Columns · Flash Fill · Remove Duplicates |
  ⋯ (Data: Workbook Links; Convert to Data Type ▸; Outline: Group ▸, Ungroup ▸)
- **File** (`23`): a menu, not a page: a "saved" line at its top, New ▸, Open ▸, Share ▸, Create a
  Copy ▸, Export ▸, Print | Rename, Move File, Version History, Info ▸, Options ▸ (keep what we can
  do offline; the rest disabled or left out)

When the window is narrower, controls drop into the ⋯ overflow from the right, as Excel's do.
