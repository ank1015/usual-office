//! The engine of Usual Office: its documents, the operations that change them, and the file
//! they are kept in. It knows nothing of browsers: the `usual-wasm` crate puts it behind
//! wasm-bindgen, and the web app calls that.
//!
//! A document is changed only by applying an operation to it ([`Op`] for a workbook). Nothing
//! else mutates one, so what a person does in the app, what an agent does through the API, and
//! what a test does are the same calls.

pub mod cell;
pub mod error;
pub mod file;
mod formula;
pub mod op;
pub mod workbook;

pub use cell::{CellRef, FormulaError, MAX_COLS, MAX_INPUT_LEN, MAX_ROWS, Value};
pub use error::Error;
pub use op::Op;
pub use workbook::{CellView, SheetInfo, Workbook};
