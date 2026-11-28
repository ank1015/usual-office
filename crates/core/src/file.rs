//! The file a workbook is kept in: JSON, with its format and version first.
//!
//! **The file is the users' data.** It lives in their browser, and before there is a cloud
//! copy nothing else has it. So:
//!
//! - A file of any version this app ever wrote must open in every later version. Each version
//!   has a fixture in `tests/fixtures/`, and a test opens every one.
//! - A change to what is written is a new version: [`VERSION`] goes up, the old version's
//!   reader stays, and a fixture of the new version is added.
//! - A file of a newer version than this app reads is refused, never opened and overwritten.
//!
//! A file is read by applying operations to a new workbook, so a file, however it was made,
//! cannot hold a workbook that operations could not.

use serde::{Deserialize, Serialize};

use crate::{Error, Op, Workbook};

mod v10;
mod v11;
mod v12;
mod v13;
mod v14;
mod v2;
mod v3;
mod v4;
mod v5;
mod v6;
mod v7;
mod v8;
mod v9;

/// What every workbook file says it is.
pub const FORMAT: &str = "usual-office/workbook";
/// The version of the file this app writes.
pub const VERSION: u32 = 14;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct FileV1 {
    #[serde(rename = "format")]
    _format: String,
    #[serde(rename = "version")]
    _version: u32,
    sheets: Vec<SheetV1>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SheetV1 {
    id: String,
    name: String,
    cells: Vec<CellV1>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct CellV1 {
    row: u32,
    col: u32,
    input: String,
}

/// The file of a workbook, at the current version.
///
/// # Panics
///
/// Never: a workbook holds only strings and numbers, which JSON always takes.
pub fn to_json(workbook: &Workbook) -> String {
    serde_json::to_string(&v14::FileV14::from(workbook)).expect("a workbook's file is always JSON")
}

/// The workbook a file holds, of this version or any earlier one.
///
/// # Errors
///
/// [`Error::NewerFile`] when a newer app wrote it, [`Error::InvalidFile`] when it is not a
/// workbook, or holds one that operations could not make.
pub fn from_json(json: &str) -> Result<Workbook, Error> {
    let header: serde_json::Value =
        serde_json::from_str(json).map_err(|e| Error::InvalidFile(e.to_string()))?;
    if header.get("format").and_then(serde_json::Value::as_str) != Some(FORMAT) {
        return Err(Error::InvalidFile(format!("its format is not {FORMAT:?}")));
    }
    let version = header
        .get("version")
        .and_then(serde_json::Value::as_u64)
        .and_then(|v| u32::try_from(v).ok())
        .ok_or_else(|| Error::InvalidFile("it has no version".into()))?;
    match version {
        1 => read_v1(header),
        2 => v2::read(header),
        3 => v5::without_relative_dates(v3::read(header)?, 3),
        4 => v5::without_relative_dates(v4::read(header)?, 4),
        5 => v5::read(header),
        6 => v6::read(header),
        7 => v7::read(header),
        8 => v8::read(header),
        9 => v9::read(header),
        10 => v10::read(header),
        11 => v11::read(header),
        12 => v12::read(header),
        13 => v13::read(header),
        14 => v14::read(header),
        v if v > VERSION => Err(Error::NewerFile { version: v }),
        v => Err(Error::InvalidFile(format!("there is no version {v}"))),
    }
}

fn read_v1(json: serde_json::Value) -> Result<Workbook, Error> {
    let file: FileV1 =
        serde_json::from_value(json).map_err(|e| Error::InvalidFile(e.to_string()))?;
    let mut workbook = empty_workbook(file.sheets.is_empty())?;
    for sheet in file.sheets {
        workbook
            .apply(Op::AddSheet {
                id: sheet.id.clone(),
                name: sheet.name,
            })
            .map_err(invalid)?;
        read_cells(&mut workbook, &sheet.id, sheet.cells)?;
    }
    Ok(workbook)
}

fn empty_workbook(empty: bool) -> Result<Workbook, Error> {
    if empty {
        return Err(Error::InvalidFile("it has no sheet".into()));
    }
    // Built from nothing by the same operations a person's edits are, so that it is checked
    // as they are.
    Ok(Workbook::without_sheets())
}

fn read_cells(workbook: &mut Workbook, id: &str, cells: Vec<CellV1>) -> Result<(), Error> {
    for cell in cells {
        workbook
            .apply(Op::SetCell {
                sheet: id.to_owned(),
                row: cell.row,
                col: cell.col,
                input: cell.input,
            })
            .map_err(invalid)?;
    }
    Ok(())
}

fn invalid(why: impl std::fmt::Display) -> Error {
    Error::InvalidFile(why.to_string())
}
