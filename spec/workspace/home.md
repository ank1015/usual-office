# Workspace: the home page

The page the app opens on (`#/`): every file, of every kind, listed, opened and made. The mock is
`spec/mocks/workspace.html`, frames 1 to 4 and the logo (frame 6, logo A).

**In another change, made at the same time:** the Upload button, the "All kinds" filter,
"Download" in a file's actions, dropping files (frame 5), and files of other kinds are
`spec/workspace/files.md`. This change leaves room for them where the mock draws them, and does
not make them.

Dates and times are shown in the browser's language and time zone. The examples here and the
acceptance tests are in US English, in UTC.

### WORKSPACE-HOME-001: The page

The page has, from top to bottom:

- a header with the logo (logo A of the mock) and the name "Usual Office", and a search box
  named "Search files";
- a region named "New", with three buttons: "New spreadsheet", "New document" and
  "New presentation";
- the files (WORKSPACE-HOME-003).

It looks as the mock does: white, hairline borders, small corners, nothing bold. The whole app
uses the Inter font, kept with the app so that it is there offline, and logo A is the app's icon
(the browser tab's, and the installed app's).

### WORKSPACE-HOME-002: Making a file

"New spreadsheet" makes a spreadsheet named "Untitled spreadsheet" and opens it. "New document"
and "New presentation" are there but disabled (`aria-disabled`): clicking them does nothing.

### WORKSPACE-HOME-003: The list of files

A table named "Files" has a row for each file: its name, which is a link that opens it, when it
was last opened, and its size, and a button named "More actions for <name>".

Files are in the order they were last opened, the most recent first, in groups, each with a row
naming it: "Today", "Previous 7 days" (opened in the 7 days before today, not today) and
"Earlier". A group with no files has no row.

When it was last opened is shown as the time for today ("10:42 AM"), the month and day for
this year ("Nov 25"), and the month, day and year before that ("Oct 28, 2025").

The size is the size of the file as it is kept: in bytes below 1 KB ("512 B"), in KB rounded to
the nearest whole one below 1 MB ("18 KB"; 3000 bytes is "3 KB"), and in MB rounded to one
decimal from 1 MB ("2.4 MB"), with 1 KB = 1024 bytes and 1 MB = 1024 KB.

### WORKSPACE-HOME-004: Opening a file

A file is opened by clicking its name, or with "Open" in its actions. Opening it makes it the
most recently opened: back on the page, it is first, under "Today".

### WORKSPACE-HOME-005: Sorting

A button named "Sort: last opened" opens a menu named "Sort" with "Last opened" and "Name".
"Name" lists the files by name, A to Z, ignoring case, with no groups; the button is then named
"Sort: name". "Last opened" goes back to the order of WORKSPACE-HOME-003.

### WORKSPACE-HOME-006: Searching

Typing in "Search files" lists only the files whose names contain what was typed, ignoring case,
as it is typed. "Ignoring case" means exactly this: the name and what was typed are each
lowercased as the browser lowercases text in the page's language (`toLocaleLowerCase()`), and
the one is looked for in the other. What that leaves out (a Greek final sigma, say) is not
asked for. When no file's name does, the page says "No files match". Emptying the box lists
every file again.

### WORKSPACE-HOME-007: List and grid

Two buttons, "List view" and "Grid view", show the files as the table, or as a list named "Files"
of tiles, each with a drawing of the file's kind, its name (a link that opens it), when it was
last opened, and its "More actions for <name>" button. The pressed one says which is shown
(`aria-pressed`). The choice is kept by the browser: after a reload, the same view is shown.

### WORKSPACE-HOME-008: A file's actions

"More actions for <name>" opens a menu named "Actions for <name>" with "Open", "Rename",
"Make a copy" and "Delete", in that order (`spec/workspace/files.md` adds "Download" before
"Delete"). It opens below its button, right-aligned with it, over whatever is under it (the mock
draws it a little higher; where exactly is not asked for, so long as it is by its button and
not cut off). Escape, or clicking anywhere else, closes it.

### WORKSPACE-HOME-009: Renaming

"Rename" makes the file's name a text box named "File name", holding the name, all of it selected.
Enter keeps what was typed. Escape keeps the name it had, and so does a name that is empty or only
spaces. Renaming does not change when the file was last opened.

### WORKSPACE-HOME-010: Making a copy

"Make a copy" makes a new file named "Copy of <name>", with the same content, and does not open
it. The copy counts as opened now: it is listed first.

### WORKSPACE-HOME-011: Deleting

"Delete" asks first, in the page (not the browser's own dialog): a dialog named "Delete <name>?"
with the buttons "Delete" and "Cancel". "Delete" deletes the file; "Cancel" keeps it.

A file on the signed-in account is deleted there too, so that it is not listed again under "On
your account" after a reload. When the account owns it, the dialog says so before it is deleted
("It is deleted from your account, and for everyone it is shared with."), and "Delete" deletes it
from the server and then from this device. When the server cannot delete it (offline, signed out,
or it refuses), the dialog says why and the file is kept, here and on the account; a file the
server no longer has is deleted from this device. A file shared with the account by someone else
is deleted only from this device, and the dialog says it is still shared with you.

### WORKSPACE-HOME-012: No files

With no files, the page says "No files yet" where the files would be, and "New" is there as
always.

### WORKSPACE-HOME-013: Kept

Files, their names, when they were last opened, and the view (WORKSPACE-HOME-007) are kept by the
browser, and are the same after a reload. Files kept by the app before this change, which have
no "last opened" of their own, are listed as last opened when they last changed, and open as
before.
