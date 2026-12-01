# Pages: changing cells, data, comments, and the picture agents see

Step 3 of pages (`docs/decisions/0024-pages-change-cells-take-comments-and-are-seen.md`).
`spec/pages/pages.md` is step 1, `spec/pages/editing.md` step 2.

## Changing cells

### PAGES-DATA-001: A page changes cells

In a page's scripts, `usual.setCell("Sheet1!B2", "42")`, `usual.setCells([{ address, input }, …])`
(at most 500) and `usual.clearRange("Sheet1!A1:C9")` change cells of a sheet, as if typed there, and
give a promise that is kept once the change is made. An address must name a sheet (a page has no
cells); one naming a page or nothing is refused, saying why, and nothing changes.

### PAGES-DATA-002: Only when a person acts

A page's change is made only while the person viewing the page has just clicked, pressed a key or
typed in it. One made as the page opens, on a timer, or later than a few seconds after the person
acted is refused ("A page changes cells only when someone clicks or types in it"), and nothing
changes: opening a page never changes the file. Changes are also refused in Edit mode, to those who
may only view the file ("You can only view this file"), and past 20 a second.

### PAGES-DATA-003: Inputs bound to a cell

An `<input>`, `<select>` or `<textarea>` with `data-bind` naming one cell (a binding of one cell, or
an address) shows the cell's input and is kept up to date; when a person changes it (`change`: on
leaving the field or pressing Enter, or choosing an option), the cell is set to its value. A
checkbox sets TRUE or FALSE. Bound to more than one cell, it shows the first and changes nothing.

### PAGES-DATA-004: Each change is the person's

Each change a page makes is one change: in the file's history as the person's, undone (and redone)
as one, and shown to others at once, as one typed in the sheet is.

## The Data tab

### PAGES-DATA-005: Bindings

A page's ribbon has a Data tab; its "Data Pane" opens the Data pane beside the page. It lists the
page's bindings: each one's name, its range (as `Sheet1!B2:C9`), and how many elements show it.
"Add Binding" adds one, by name and range; a binding's range is changed by editing it, its name by
renaming it (the elements that show it then show it by its new name), and it is taken out by its ✕.
Each is one change, undone as one; a name or range the page cannot have is refused, saying why.

### PAGES-DATA-006: Bound elements, and what shows nothing

The Data pane lists the page's elements with `data-bind`: what each is bound to and what it shows.
Those that show nothing are marked, saying why: no binding has the name, the address names no
sheet's cells. Clicking one selects it in Edit mode.

### PAGES-DATA-007: What the page read and changed

The Data pane lists the ranges the running page's scripts read (`getRange`, `getCell`) and the cells
it changed, most recent first, since it started.

## Comments

### PAGES-REVIEW-001: Commenting on an element

With an element selected in Edit mode, Review's "New Comment" (and the element's own "Comment"
in its selection label) starts a thread on it. Replying, editing, resolving and deleting are as on
a cell's comments, each one change.

### PAGES-REVIEW-002: Seeing comments

An element with an open thread shows a comment mark at its top right, in Edit mode and out of it;
clicking it opens the thread. Review's "Show Comments" lists the page's threads, each with the
element it is on; one whose element was taken out stays, saying so, until it is resolved or deleted.

### PAGES-REVIEW-003: Agents and comments

`read_page` gives the page's comment threads: each one's ID, element, whether it is resolved, and its
messages (author, text, time). An agent replies, resolves and starts threads with
`apply_operations` (`replyComment`, `resolveThread`, `addComment` with `element`), credited to it.

## The picture agents see

### PAGES-RENDER-001: render_page

`render_page {file, page, width?}` gives an agent a picture (PNG) of the page as a person sees it,
`width` pixels wide (320 to 1920; 1280 if not given), as tall as the page (at most 4000 pixels), and
what went wrong as it ran: its scripts' errors and refused requests, and sites it could not reach.
It waits for the page to load and settle, at most 15 seconds, and says if it had to stop waiting.

### PAGES-RENDER-002: Only what the agent may read

`render_page` shows only a file the agent may read. The address the browser opens shows that page
alone, read only, and works for one minute.
