# Sheets: the editor's look

Everything around the grid, laid out as Google Sheets lays it out (its menu bar left out), looking
like the workspace page: the header, the toolbar, the formula bar and the bottom bar. This change
puts every control in its place; what most of them do comes in later changes, and until then they
are there but disabled. The mock is `spec/mocks/sheet-editor.html`, frames 1 and 6.

Not asked for here: what the toolbar's controls do (other than hiding the toolbar), typing in the
name box, the selection's summary at the bottom bar's right end, the tabs' menus, the list of all
sheets, a toolbar narrower than 1280 pixels.

Stored data: none.

### SHEETS-CHROME-001: The editor fills the window

The editor is, from the top of the browser's window down: the header, the toolbar, the formula bar,
the grid and the bottom bar. They fill the window: the header's top is the window's top, the bottom
bar's bottom is the window's bottom, and the grid takes the height left. The page itself never scrolls, in either direction, at any window size from 800 × 600 up. Only
two things scroll inside it: the grid, and the tab list "Sheets", sideways, when its tabs are wider
than the room the bottom bar leaves it (as it does now: a new tab is scrolled into view).

### SHEETS-CHROME-002: The header

The header has, from the left: a link named "Back to the workspace", which shows the app's logo
(logo A, as on the workspace page) and opens the workspace; the text box "File name"; and the
status (`role="status"`). What the file name and the status do is as before.

### SHEETS-CHROME-003: The toolbar

Below the header, a toolbar (`role="toolbar"`) named "Formatting" has these controls, in this order
from the left, each named as written:

1. Search, Undo, Redo, Print, Paint format: buttons.
2. Zoom: a button showing `100%`.
3. Format as currency, Format as percent, Decrease decimal places, Increase decimal places: buttons.
4. More formats: a button showing `123`.
5. Font: a button showing `Inter`.
6. A group (`role="group"`) named "Font size" holding, in order: a button "Decrease font size", a
   text box "Font size" holding `10`, and a button "Increase font size".
7. Bold, Italic, Strikethrough: buttons, not pressed (`aria-pressed="false"`).
8. Text color, Fill color, Borders, Merge cells: buttons.
9. Horizontal align, Vertical align, Text wrapping, Text rotation: buttons.
10. Insert link, Insert comment, Insert chart, Create a filter, Convert to table, Functions: buttons.
11. Hide the toolbar: a button at the toolbar's right end.

At a window 1280 pixels wide or wider, they are all in one row, each wholly inside the window.
In a narrower window, the controls that do not fit are cut off by the window's right edge (putting
them in a menu is for later); the page still does not scroll.

Every control but "Hide the toolbar" is disabled (`aria-disabled="true"`) and does nothing when
clicked; the "Font size" text box cannot be typed into. Each later change that makes a control work
takes its `aria-disabled` away.

### SHEETS-CHROME-004: Hiding the toolbar

"Hide the toolbar" hides the toolbar: it is no longer shown, the formula bar moves up under the
header, and the grid takes the height that was the toolbar's. A button named "Show the toolbar"
appears at the header's right end; it shows the toolbar again and is no longer shown itself.

After either button is clicked, the keyboard goes back to the cells: typing goes into the selected
cell. Whether the toolbar is hidden is not kept: a spreadsheet opens with its toolbar shown.

### SHEETS-CHROME-005: The formula bar

Below the toolbar (under the header, when the toolbar is hidden), from the left: a text box named
"Name box" holding the selected cell's address (as `A1`), the text `fx`, and the text box "Cell
input", which holds what the selected cell was given (as before), and takes the rest of the row.
When the selected cell changes, the name box holds the new one's address. What typing in the name box does is
`spec/sheets/grid.md`'s, not this change's.

### SHEETS-CHROME-006: The bottom bar

Below the grid, from the left: the button "Add sheet", a button named "All sheets", disabled
(`aria-disabled="true"`), and the tab list "Sheets" (`spec/sheets/tabs.md`). "Add sheet" is before
the tabs, not inside the tab list, and does what SHEETS-TABS-002 says.

### SHEETS-CHROME-007: The cells' text

The cells show their text in the Inter font, at 10 points (13⅓ CSS pixels), as the toolbar's Font
and Font size say.
