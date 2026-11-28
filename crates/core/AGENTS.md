# crates/core: the engine

Documents, the operations that change them, and their files. Pure Rust: it builds and is
tested natively (`cargo test -p usual-core`), and knows nothing of browsers.

## Rules

- **Only `Workbook::apply` changes a workbook.** Every public way to change one is an `Op`.
- **A refused operation changes nothing.** Check everything before changing anything, and
  return an `Error`. `tests/workbook.rs` has a test that a refused operation leaves the workbook
  as it was: add each new refusal to it.
- **No clock, no randomness, no I/O.** IDs are given in the operation by the caller.
- **Limits are Excel's** (rows, columns, cell length, sheet names), so that every workbook can be
  saved as an Excel file. Say so where a limit is defined.
- **Errors**: one variant per reason, with a `code()` that never changes once shipped (the app
  and other programs match on it) and a message for people.
- **Types the app sees** derive `Serialize`, `Deserialize` and, under the `tsify` feature,
  `tsify::Tsify`: that is how TypeScript gets them. Field names are camelCase on the wire.

## The file format: the users' data

`src/file.rs` reads and writes a workbook's file. Its doc comment has the rules; in short:

- A change to what is written is a **new version**: `VERSION` goes up, a reader for the new
  version is added, the old readers stay, and a fixture `tests/fixtures/v<N>.json` is added.
  `tests/file.rs` fails if a version has no fixture.
- A fixture, once added, is never changed: it is what a person's browser holds.
- A file is read by applying operations, so reading checks it as editing would.
- A change here is made only when a requirement needs it (`docs/decisions/0008-no-person-reviews.md`).

## Recipes

**Add an operation**

1. A variant in `Op` (`src/op.rs`), with a doc comment saying what it does.
2. Its arm in `Workbook::apply` (`src/workbook.rs`): checks first, then the change.
3. Tests in `tests/workbook.rs`: what it does, and each way it is refused (in
   `a_refused_operation_changes_nothing` too).
4. If it adds something to a workbook that its file does not hold yet, the file format needs a new
   version (above).
5. The TypeScript type comes by itself; use it from `packages/core` and the app.

**Add a kind of cell value**: a variant of `Value` (`src/cell.rs`), how an input becomes it in
`Value::parse`, tests in `cell.rs`, and how the app shows it (`apps/web/src/sheet/Grid.tsx`,
`display`).
