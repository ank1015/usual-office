//! The operations that change a workbook: the only way one changes.

use serde::{Deserialize, Deserializer, Serialize, de};

use crate::{BorderPatch, Error, FormatPatch, Range};

/// The shape of the merges to make in a range.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub enum MergeHow {
    All,
    Horizontally,
    Vertically,
}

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
        #[serde(deserialize_with = "whole_number")]
        row: u32,
        #[serde(deserialize_with = "whole_number")]
        col: u32,
        input: String,
    },
    /// Adds a sheet after the last.
    AddSheet { id: String, name: String },
    /// Renames a sheet.
    RenameSheet { sheet: String, name: String },
    /// Removes a sheet and its contents, unless it is the only visible sheet.
    RemoveSheet { sheet: String },
    /// Empties the inputs in all of the ranges as one change, leaving their layout and formats.
    ClearCells { sheet: String, ranges: Vec<Range> },
    /// Sets or unsets the given format attributes and leaves the rest alone.
    SetFormat {
        sheet: String,
        range: Range,
        #[serde(deserialize_with = "format_value")]
        format: FormatPatch,
    },
    /// Unsets every format attribute in the range.
    ClearFormat { sheet: String, range: Range },
    /// Sets or clears the given borders and leaves the other lines alone.
    SetBorders {
        sheet: String,
        range: Range,
        #[serde(deserialize_with = "format_value")]
        borders: BorderPatch,
    },
    /// Makes merged cells, keeping only their top-left inputs.
    Merge {
        sheet: String,
        range: Range,
        how: MergeHow,
    },
    /// Undoes every merge touching the range.
    Unmerge { sheet: String, range: Range },
    /// Sets the width of the given columns in pixels.
    SetColumnWidth {
        sheet: String,
        #[serde(deserialize_with = "whole_number")]
        start: u32,
        #[serde(deserialize_with = "whole_number")]
        end: u32,
        #[serde(deserialize_with = "whole_number")]
        width: u32,
    },
    /// Sets the height of the given rows in pixels.
    SetRowHeight {
        sheet: String,
        #[serde(deserialize_with = "whole_number")]
        start: u32,
        #[serde(deserialize_with = "whole_number")]
        end: u32,
        #[serde(deserialize_with = "whole_number")]
        height: u32,
    },
    /// Hides the given columns.
    HideColumns {
        sheet: String,
        #[serde(deserialize_with = "whole_number")]
        start: u32,
        #[serde(deserialize_with = "whole_number")]
        end: u32,
    },
    /// Shows the given columns.
    ShowColumns {
        sheet: String,
        #[serde(deserialize_with = "whole_number")]
        start: u32,
        #[serde(deserialize_with = "whole_number")]
        end: u32,
    },
    /// Hides the given rows.
    HideRows {
        sheet: String,
        #[serde(deserialize_with = "whole_number")]
        start: u32,
        #[serde(deserialize_with = "whole_number")]
        end: u32,
    },
    /// Shows the given rows.
    ShowRows {
        sheet: String,
        #[serde(deserialize_with = "whole_number")]
        start: u32,
        #[serde(deserialize_with = "whole_number")]
        end: u32,
    },
    /// Sets the number of rows and columns frozen at the top and left.
    Freeze {
        sheet: String,
        #[serde(deserialize_with = "whole_number")]
        rows: u32,
        #[serde(deserialize_with = "whole_number")]
        columns: u32,
    },
    /// Resizes a sheet, clipping anything outside the new boundaries.
    SetSheetSize {
        sheet: String,
        #[serde(deserialize_with = "whole_number")]
        rows: u32,
        #[serde(deserialize_with = "whole_number")]
        columns: u32,
    },
    /// Sets the sheet's tab colour, or clears it with null.
    SetSheetColor {
        sheet: String,
        #[serde(deserialize_with = "format_value")]
        #[cfg_attr(feature = "tsify", tsify(type = "string | null"))]
        color: Option<String>,
    },
    /// Hides a sheet, unless it is the only visible one.
    HideSheet { sheet: String },
    /// Shows a sheet.
    ShowSheet { sheet: String },
    /// Moves a sheet to a zero-based position in the workbook.
    MoveSheet {
        sheet: String,
        #[serde(deserialize_with = "whole_number")]
        to: u32,
    },
    /// Makes a visible copy of a sheet directly after it.
    DuplicateSheet { sheet: String, id: String },
    /// Inserts `count` empty rows before row `at` (`at` may be the row count: after the last).
    /// Everything below moves down, and formulas in every sheet are rewritten to follow.
    InsertRows {
        sheet: String,
        #[serde(deserialize_with = "whole_number")]
        at: u32,
        #[serde(deserialize_with = "whole_number")]
        count: u32,
    },
    /// Inserts `count` empty columns before column `at`, as `InsertRows` does rows.
    InsertColumns {
        sheet: String,
        #[serde(deserialize_with = "whole_number")]
        at: u32,
        #[serde(deserialize_with = "whole_number")]
        count: u32,
    },
    /// Deletes the rows from `start` to `end` with all they hold; the rows below move up. A
    /// reference to a deleted cell becomes `#REF!`. A sheet keeps at least one row.
    DeleteRows {
        sheet: String,
        #[serde(deserialize_with = "whole_number")]
        start: u32,
        #[serde(deserialize_with = "whole_number")]
        end: u32,
    },
    /// Deletes the columns from `start` to `end`, as `DeleteRows` does rows.
    DeleteColumns {
        sheet: String,
        #[serde(deserialize_with = "whole_number")]
        start: u32,
        #[serde(deserialize_with = "whole_number")]
        end: u32,
    },
    /// Inserts empty cells in the range, pushing the cells there and below it (or right of it)
    /// down (or right). The sheet grows to keep what is pushed.
    InsertCells {
        sheet: String,
        range: Range,
        shift: InsertShift,
    },
    /// Deletes the cells in the range, pulling the cells below it (or right of it) up (or left).
    DeleteCells {
        sheet: String,
        range: Range,
        shift: DeleteShift,
    },
}

/// Which way inserted cells push the others.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub enum InsertShift {
    Down,
    Right,
}

/// Which way the cells after deleted ones move.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub enum DeleteShift {
    Up,
    Left,
}

// A number from JavaScript can be fractional or negative even though the operation wants a
// nonnegative integer. Keep its refusal in the same category as other bounds violations.
pub(crate) fn whole_number<'de, D: Deserializer<'de>>(d: D) -> Result<u32, D::Error> {
    u32::deserialize(d).map_err(|e| {
        de::Error::custom(format!(
            "[{}] expected a nonnegative whole number: {e}",
            Error::Bounds("").code()
        ))
    })
}

fn format_value<'de, D: Deserializer<'de>, T: Deserialize<'de>>(d: D) -> Result<T, D::Error> {
    T::deserialize(d)
        .map_err(|e| de::Error::custom(format!("[{}] {e}", Error::InvalidFormat("").code())))
}
