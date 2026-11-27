//! Why the engine refused something.

use std::fmt;

/// Why an operation, or a file, was refused. A refused operation changes nothing.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    /// No sheet has this ID.
    UnknownSheet(String),
    /// A sheet has this ID already.
    DuplicateSheetId(String),
    /// A sheet has this name already. Names are compared without case, as Excel does.
    DuplicateSheetName(String),
    /// A sheet's ID is empty or too long.
    InvalidSheetId(String),
    /// A sheet's name is not one Excel would take: why is said.
    InvalidSheetName { name: String, reason: &'static str },
    /// A workbook keeps at least one sheet.
    LastSheet,
    /// The cell is past the sheet's last row or column.
    OutOfBounds { row: u32, col: u32 },
    /// Not an address such as `B3`.
    InvalidAddress(String),
    /// A cell's input is longer than a cell holds.
    InputTooLong { len: usize },
    /// The file is not a workbook, or is broken: what is wrong is said.
    InvalidFile(String),
    /// The file was written by a newer version of the app than this one.
    NewerFile { version: u32 },
}

impl Error {
    /// A short name for the kind of error, which does not change between versions.
    pub fn code(&self) -> &'static str {
        match self {
            Self::UnknownSheet(_) => "unknown_sheet",
            Self::DuplicateSheetId(_) => "duplicate_sheet_id",
            Self::DuplicateSheetName(_) => "duplicate_sheet_name",
            Self::InvalidSheetId(_) => "invalid_sheet_id",
            Self::InvalidSheetName { .. } => "invalid_sheet_name",
            Self::LastSheet => "last_sheet",
            Self::OutOfBounds { .. } => "out_of_bounds",
            Self::InvalidAddress(_) => "invalid_address",
            Self::InputTooLong { .. } => "input_too_long",
            Self::InvalidFile(_) => "invalid_file",
            Self::NewerFile { .. } => "newer_file",
        }
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnknownSheet(id) => write!(f, "no sheet has the ID {id:?}"),
            Self::DuplicateSheetId(id) => write!(f, "a sheet has the ID {id:?} already"),
            Self::DuplicateSheetName(name) => write!(f, "a sheet is named {name:?} already"),
            Self::InvalidSheetId(id) => {
                write!(f, "{id:?} is not a sheet ID: one is 1 to 64 characters")
            }
            Self::InvalidSheetName { name, reason } => {
                write!(f, "{name:?} is not a sheet name: {reason}")
            }
            Self::LastSheet => write!(f, "a workbook keeps at least one sheet"),
            Self::OutOfBounds { row, col } => write!(
                f,
                "row {row}, column {col} is outside the sheet, which has {} rows and {} columns",
                crate::MAX_ROWS,
                crate::MAX_COLS
            ),
            Self::InvalidAddress(address) => {
                write!(f, "{address:?} is not a cell address such as B3")
            }
            Self::InputTooLong { len } => write!(
                f,
                "the input is {len} characters, and a cell holds {}",
                crate::MAX_INPUT_LEN
            ),
            Self::InvalidFile(why) => write!(f, "not a workbook file: {why}"),
            Self::NewerFile { version } => write!(
                f,
                "the file is of version {version}, written by a newer app: this one reads up to {}",
                crate::file::VERSION
            ),
        }
    }
}

impl std::error::Error for Error {}
