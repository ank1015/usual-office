# Workspace: files in and out

Files of any kind go into the workspace (uploaded, or dropped on the page) and come out again
(downloaded). Only spreadsheets open for now; files of other kinds are kept, listed and
downloaded until their editors exist. The mock is `spec/mocks/workspace.html`: the Upload button
and the "All kinds" filter of frame 1, "Download" in frame 2, and frame 5.

**Made at the same time as** `spec/workspace/home.md`, the page these are on. Where this change
needs a part of that page (the files' list, a file's actions), it is the same part, not another.

### WORKSPACE-FILES-001: Uploading

A button named "Upload", by the files, opens the browser's file picker, for one file or many.
Every file chosen is added to the workspace, with the name it had, and counts as opened now. The
page then says, as a status, "Uploaded <name>" for one file, or "<n> files uploaded" for several.

### WORKSPACE-FILES-002: Dropping files on the page

Dragging files over the page shows "Drop to upload" over all of it. Dropping them adds them as
"Upload" does. Dragging them away again, without dropping, hides it.

### WORKSPACE-FILES-003: Kinds of file

A file's kind is from the end of its name, whatever its case:

| Kind         | Names ending in                                             |
| ------------ | ----------------------------------------------------------- |
| Spreadsheet  | `.usheet`, `.xlsx`, `.xlsm`, `.xls`, `.ods`, `.csv`, `.tsv` |
| Document     | `.docx`, `.doc`, `.odt`, `.rtf`, `.txt`, `.md`              |
| Presentation | `.pptx`, `.ppt`, `.odp`                                     |
| Other        | anything else                                               |

A spreadsheet made in the app is a Spreadsheet. Each kind has its icon, as in the mock; files of
the Other kind have a grey one of their own.

### WORKSPACE-FILES-004: The kind filter

A button named "Kind: all" opens a menu named "Kind" with "All kinds", "Spreadsheets",
"Documents", "Presentations" and "Other files". Choosing one lists only the files of that kind,
and the button is then named for it: "Kind: all", "Kind: spreadsheets", "Kind: documents",
"Kind: presentations" or "Kind: other files". It works
together with searching and sorting: what is listed is what all three leave.

### WORKSPACE-FILES-005: The app's own file

A spreadsheet's file in the app's own format is named `<name>.usheet`. Uploaded, it becomes a
spreadsheet like one made in the app, named `<name>` (without `.usheet`): it opens, and is
edited, as one made here is. A `.usheet` file the app cannot read (broken, or written by a newer
version) is added, with its whole name, as a file that cannot be opened (WORKSPACE-FILES-006):
not lost. A Word file (`.docx`) uploaded becomes a workbook too, whose one tab is its document
(DOCS-FILE-011).

### WORKSPACE-FILES-006: A file that cannot be opened yet

Opening a file that is not a spreadsheet the app can open (any other kind, or a spreadsheet in
another format, such as `.xlsx`) shows a page saying "<name> can't be opened yet", with a button
named "Download" and a link named "Back to files".

### WORKSPACE-FILES-007: Downloading

A file's actions have "Download", before "Delete". It saves the file to the computer:

- a spreadsheet made in the app, or uploaded as `.usheet`, as `<name>.usheet`, in the app's own
  format, as it is now;
- any other file, as it was uploaded: the same name, the same bytes.

### WORKSPACE-FILES-008: Kept

Uploaded files are kept by the browser as every file is, after a reload too, and are renamed,
copied ("Copy of <name>", with the same bytes) and deleted as any file is. Their size is the size
of their bytes. Files kept before this change are listed and open as before.
