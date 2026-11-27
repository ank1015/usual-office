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

/// What every workbook file says it is.
pub const FORMAT: &str = "usual-office/workbook";
/// The version of the file this app writes.
pub const VERSION: u32 = 1;

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct FileV1 {
    format: String,
    version: u32,
    sheets: Vec<SheetV1>,
}

#[derive(Serialize, Deserialize)]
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
    let file = FileV1 {
        format: FORMAT.into(),
        version: VERSION,
        sheets: workbook
            .sheets
            .iter()
            .map(|sheet| SheetV1 {
                id: sheet.id.clone(),
                name: sheet.name.clone(),
                cells: sheet
                    .cells
                    .iter()
                    .map(|(at, input)| CellV1 {
                        row: at.row,
                        col: at.col,
                        input: input.clone(),
                    })
                    .collect(),
            })
            .collect(),
    };
    serde_json::to_string(&file).expect("a workbook's file is always JSON")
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
        v if v > VERSION => Err(Error::NewerFile { version: v }),
        v => Err(Error::InvalidFile(format!("there is no version {v}"))),
    }
}

fn read_v1(json: serde_json::Value) -> Result<Workbook, Error> {
    let file: FileV1 =
        serde_json::from_value(json).map_err(|e| Error::InvalidFile(e.to_string()))?;
    if file.sheets.is_empty() {
        return Err(Error::InvalidFile("it has no sheet".into()));
    }
    // Built from nothing by the same operations a person's edits are, so that it is checked
    // as they are.
    let mut workbook = Workbook { sheets: Vec::new() };
    let invalid = |e: Error| Error::InvalidFile(e.to_string());
    for sheet in file.sheets {
        workbook
            .apply(Op::AddSheet {
                id: sheet.id.clone(),
                name: sheet.name,
            })
            .map_err(invalid)?;
        for cell in sheet.cells {
            workbook
                .apply(Op::SetCell {
                    sheet: sheet.id.clone(),
                    row: cell.row,
                    col: cell.col,
                    input: cell.input,
                })
                .map_err(invalid)?;
        }
    }
    Ok(workbook)
}
