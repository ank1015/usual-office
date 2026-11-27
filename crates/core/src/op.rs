//! The operations that change a workbook: the only way one changes.

use serde::{Deserialize, Serialize};

/// One change to a workbook. Applying it either does all of it or, refused, nothing.
///
/// IDs are given by the caller, not made here: the engine makes no random numbers, so the same
/// operations on the same workbook always give the same workbook.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Op {
    /// Sets a cell's input, as a person types it. An empty input empties the cell.
    SetCell {
        sheet: String,
        row: u32,
        col: u32,
        input: String,
    },
    /// Adds a sheet after the last.
    AddSheet { id: String, name: String },
    /// Renames a sheet.
    RenameSheet { sheet: String, name: String },
    /// Removes a sheet, with its cells. Not the last one.
    RemoveSheet { sheet: String },
}
