//! A workbook: its sheets, and their cells.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::formula::{Formulas, Place};
use crate::{CellRef, Error, MAX_INPUT_LEN, Op, Value};

/// A workbook. It always has at least one sheet.
#[derive(Debug, Clone, PartialEq)]
pub struct Workbook {
    pub(crate) sheets: Vec<Sheet>,
    formulas: Formulas,
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Sheet {
    pub(crate) id: String,
    pub(crate) name: String,
    /// The inputs of the cells that are not empty, in row and then column order.
    pub(crate) cells: BTreeMap<CellRef, String>,
}

/// A sheet, as it is listed.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
pub struct SheetInfo {
    pub id: String,
    pub name: String,
}

/// A cell with an input: what was typed, and what it stands for.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
pub struct CellView {
    pub row: u32,
    pub col: u32,
    pub input: String,
    pub value: Value,
}

/// The first sheet of a new workbook.
const FIRST_SHEET_ID: &str = "sheet-1";
const FIRST_SHEET_NAME: &str = "Sheet1";
const MAX_SHEET_ID_LEN: usize = 64;
/// Excel's limit, so that every workbook can be saved as one.
const MAX_SHEET_NAME_LEN: usize = 31;

impl Default for Workbook {
    fn default() -> Self {
        Self::new()
    }
}

impl Workbook {
    /// A new workbook, with one empty sheet.
    pub fn new() -> Self {
        Self {
            sheets: vec![Sheet {
                id: FIRST_SHEET_ID.into(),
                name: FIRST_SHEET_NAME.into(),
                cells: BTreeMap::new(),
            }],
            formulas: Formulas::default(),
        }
    }

    pub(crate) fn without_sheets() -> Self {
        Self {
            sheets: Vec::new(),
            formulas: Formulas::default(),
        }
    }

    /// Applies an operation. Refused, it changes nothing.
    ///
    /// # Errors
    ///
    /// Why the operation was refused.
    pub fn apply(&mut self, op: Op) -> Result<(), Error> {
        match op {
            Op::SetCell {
                sheet,
                row,
                col,
                input,
            } => {
                let at = CellRef::new(row, col)?;
                if input.chars().count() > MAX_INPUT_LEN {
                    return Err(Error::InputTooLong {
                        len: input.chars().count(),
                    });
                }
                let sheet = self.sheet_index(&sheet)?;
                let cells = &mut self.sheets[sheet].cells;
                if input.trim().is_empty() {
                    cells.remove(&at);
                } else {
                    cells.insert(at, input);
                }
                self.formulas.edit(&self.sheets, Place { sheet, at });
            }
            Op::AddSheet { id, name } => {
                check_sheet_id(&id)?;
                if self.sheets.iter().any(|s| s.id == id) {
                    return Err(Error::DuplicateSheetId(id));
                }
                self.check_sheet_name(&name, None)?;
                self.sheets.push(Sheet {
                    id,
                    name,
                    cells: BTreeMap::new(),
                });
                self.formulas.sheets_changed(&self.sheets);
            }
            Op::RenameSheet { sheet, name } => {
                let index = self.sheet_index(&sheet)?;
                self.check_sheet_name(&name, Some(index))?;
                if self.sheets[index].name != name {
                    let changes = self.formulas.renamed_inputs(
                        &self.sheets,
                        &self.sheets[index].name,
                        &name,
                    )?;
                    for (place, input) in changes {
                        self.sheets[place.sheet].cells.insert(place.at, input);
                    }
                    self.sheets[index].name = name;
                    self.formulas.sheets_changed(&self.sheets);
                }
            }
            Op::RemoveSheet { sheet } => {
                let index = self.sheet_index(&sheet)?;
                if self.sheets.len() == 1 {
                    return Err(Error::LastSheet);
                }
                self.sheets.remove(index);
                self.formulas.sheets_changed(&self.sheets);
            }
        }
        Ok(())
    }

    /// The sheets, in order.
    pub fn sheets(&self) -> Vec<SheetInfo> {
        self.sheets
            .iter()
            .map(|s| SheetInfo {
                id: s.id.clone(),
                name: s.name.clone(),
            })
            .collect()
    }

    /// The cells of a sheet that have an input, in row and then column order.
    ///
    /// # Errors
    ///
    /// [`Error::UnknownSheet`] when no sheet has the ID.
    pub fn cells(&self, sheet: &str) -> Result<Vec<CellView>, Error> {
        let sheet = self.sheet_index(sheet)?;
        Ok(self.sheets[sheet]
            .cells
            .iter()
            .map(|(&at, input)| self.view(Place { sheet, at }, input))
            .collect())
    }

    /// One cell, or `None` when it is empty.
    ///
    /// # Errors
    ///
    /// [`Error::UnknownSheet`] when no sheet has the ID, [`Error::OutOfBounds`] when the cell is
    /// outside the sheet.
    pub fn cell(&self, sheet: &str, row: u32, col: u32) -> Result<Option<CellView>, Error> {
        let at = CellRef::new(row, col)?;
        let sheet = self.sheet_index(sheet)?;
        Ok(self.sheets[sheet]
            .cells
            .get(&at)
            .map(|input| self.view(Place { sheet, at }, input)))
    }

    fn view(&self, place: Place, input: &str) -> CellView {
        CellView {
            row: place.at.row,
            col: place.at.col,
            input: input.to_owned(),
            value: self.formulas.value(place, input),
        }
    }

    fn sheet_index(&self, id: &str) -> Result<usize, Error> {
        self.sheets
            .iter()
            .position(|s| s.id == id)
            .ok_or_else(|| Error::UnknownSheet(id.to_owned()))
    }

    /// A sheet name is checked as Excel checks one, so that every workbook can be saved as an
    /// Excel file. `except` is the sheet being renamed, whose own name does not count.
    fn check_sheet_name(&self, name: &str, except: Option<usize>) -> Result<(), Error> {
        let invalid = |reason| Error::InvalidSheetName {
            name: name.to_owned(),
            reason,
        };
        if name.trim().is_empty() {
            return Err(invalid("it is empty"));
        }
        if name.chars().count() > MAX_SHEET_NAME_LEN {
            return Err(invalid("it is longer than 31 characters"));
        }
        if name.contains(['[', ']', ':', '*', '?', '/', '\\']) {
            return Err(invalid("it has one of [ ] : * ? / \\"));
        }
        if name.starts_with('\'') || name.ends_with('\'') {
            return Err(invalid("it starts or ends with an apostrophe"));
        }
        let taken = self
            .sheets
            .iter()
            .enumerate()
            .any(|(i, s)| Some(i) != except && s.name.to_lowercase() == name.to_lowercase());
        if taken {
            return Err(Error::DuplicateSheetName(name.to_owned()));
        }
        Ok(())
    }
}

fn check_sheet_id(id: &str) -> Result<(), Error> {
    if id.is_empty() || id.chars().count() > MAX_SHEET_ID_LEN {
        return Err(Error::InvalidSheetId(id.to_owned()));
    }
    Ok(())
}
