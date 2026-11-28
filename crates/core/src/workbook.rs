//! A workbook: its sheets, their order and their contents.

use serde::{Deserialize, Serialize};

use crate::format::normalize_color;
use crate::formula::{Clock, Formulas, Place};
use crate::layout::AxisEdit;
use crate::sheet::Sheet;
use crate::{
    BorderLines, CellFormat, CellRef, Error, FormattedCell, MAX_COLS, MAX_INPUT_LEN, MAX_ROWS, Op,
    Range, SheetLayout, Value,
};

/// A workbook. It always has at least one visible sheet.
#[derive(Debug, Clone, PartialEq)]
pub struct Workbook {
    pub(crate) sheets: Vec<Sheet>,
    formulas: Formulas,
}

/// A sheet, as it is listed.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
pub struct SheetInfo {
    pub id: String,
    pub name: String,
    #[cfg_attr(feature = "tsify", tsify(type = "string | null"))]
    pub color: Option<String>,
    pub hidden: bool,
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
            sheets: vec![Sheet::new(FIRST_SHEET_ID.into(), FIRST_SHEET_NAME.into())],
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
            } => self.set_cell(&sheet, row, col, input),
            Op::ClearCells { sheet, ranges } => {
                self.prune_cells(&sheet, |s| s.clear_cells(&ranges))
            }
            Op::SetFormat {
                sheet,
                range,
                format,
            } => self.sheet_mut(&sheet)?.set_format(range, format),
            Op::ClearFormat { sheet, range } => self.sheet_mut(&sheet)?.clear_format(range),
            Op::SetBorders {
                sheet,
                range,
                borders,
            } => self.sheet_mut(&sheet)?.set_borders(range, borders),
            Op::Merge { sheet, range, how } => self.prune_cells(&sheet, |s| s.merge(range, how)),
            Op::Unmerge { sheet, range } => self.sheet_mut(&sheet)?.unmerge(range),
            Op::SetColumnWidth {
                sheet,
                start,
                end,
                width,
            } => {
                self.sheet_mut(&sheet)?
                    .columns
                    .edit(start, end, MAX_COLS, AxisEdit::Resize(width))
            }
            Op::SetRowHeight {
                sheet,
                start,
                end,
                height,
            } => self
                .sheet_mut(&sheet)?
                .rows
                .edit(start, end, MAX_ROWS, AxisEdit::Resize(height)),
            Op::HideColumns { sheet, start, end } => {
                self.sheet_mut(&sheet)?
                    .columns
                    .edit(start, end, MAX_COLS, AxisEdit::Hide)
            }
            Op::ShowColumns { sheet, start, end } => {
                self.sheet_mut(&sheet)?
                    .columns
                    .edit(start, end, MAX_COLS, AxisEdit::Show)
            }
            Op::HideRows { sheet, start, end } => {
                self.sheet_mut(&sheet)?
                    .rows
                    .edit(start, end, MAX_ROWS, AxisEdit::Hide)
            }
            Op::ShowRows { sheet, start, end } => {
                self.sheet_mut(&sheet)?
                    .rows
                    .edit(start, end, MAX_ROWS, AxisEdit::Show)
            }
            Op::Freeze {
                sheet,
                rows,
                columns,
            } => self.sheet_mut(&sheet)?.freeze(rows, columns),
            Op::SetSheetSize {
                sheet,
                rows,
                columns,
            } => self.prune_cells(&sheet, |s| s.resize(rows, columns)),
            Op::AddSheet { id, name } => self.add_sheet(id, name),
            Op::RenameSheet { sheet, name } => self.rename_sheet(&sheet, name),
            Op::RemoveSheet { sheet } => self.remove_sheet(&sheet),
            Op::SetSheetColor { sheet, mut color } => {
                if let Some(color) = &mut color {
                    normalize_color(color)?;
                }
                self.sheet_mut(&sheet)?.color = color;
                Ok(())
            }
            Op::HideSheet { sheet } => {
                let index = self.sheet_index(&sheet)?;
                self.check_visible_remains(index)?;
                self.sheets[index].hidden = true;
                Ok(())
            }
            Op::ShowSheet { sheet } => {
                self.sheet_mut(&sheet)?.hidden = false;
                Ok(())
            }
            Op::MoveSheet { sheet, to } => self.move_sheet(&sheet, to as usize),
            Op::DuplicateSheet { sheet, id } => self.duplicate_sheet(&sheet, id),
        }
    }

    fn set_cell(&mut self, id: &str, row: u32, col: u32, input: String) -> Result<(), Error> {
        let at = CellRef::new(row, col)?;
        let len = input.chars().count();
        if len > MAX_INPUT_LEN {
            return Err(Error::InputTooLong { len });
        }
        let sheet = self.sheet_index(id)?;
        self.sheets[sheet].set_cell(at, input)?;
        self.formulas.edit(&self.sheets, Place { sheet, at });
        Ok(())
    }

    /// Removing a batch of inputs invalidates cross-sheet references too.
    fn prune_cells(
        &mut self,
        id: &str,
        edit: impl FnOnce(&mut Sheet) -> Result<(), Error>,
    ) -> Result<(), Error> {
        let sheet = self.sheet_mut(id)?;
        let before = sheet.cells.len();
        edit(sheet)?;
        if before != sheet.cells.len() {
            self.formulas.sheets_changed(&self.sheets);
        }
        Ok(())
    }

    fn add_sheet(&mut self, id: String, name: String) -> Result<(), Error> {
        self.check_new_id(&id)?;
        self.check_sheet_name(&name, None)?;
        self.sheets.push(Sheet::new(id, name));
        self.formulas.sheets_changed(&self.sheets);
        Ok(())
    }

    fn rename_sheet(&mut self, id: &str, name: String) -> Result<(), Error> {
        let index = self.sheet_index(id)?;
        self.check_sheet_name(&name, Some(index))?;
        if self.sheets[index].name != name {
            let changes =
                self.formulas
                    .renamed_inputs(&self.sheets, &self.sheets[index].name, &name)?;
            for (place, input) in changes {
                self.sheets[place.sheet].cells.insert(place.at, input);
            }
            self.sheets[index].name = name;
            self.formulas.sheets_changed(&self.sheets);
        }
        Ok(())
    }

    fn remove_sheet(&mut self, id: &str) -> Result<(), Error> {
        let index = self.sheet_index(id)?;
        self.check_visible_remains(index)?;
        self.sheets.remove(index);
        self.formulas.sheets_changed(&self.sheets);
        Ok(())
    }

    fn check_visible_remains(&self, index: usize) -> Result<(), Error> {
        if !self.sheets[index].hidden
            && !self
                .sheets
                .iter()
                .enumerate()
                .any(|(i, s)| i != index && !s.hidden)
        {
            return Err(Error::LastVisibleSheet);
        }
        Ok(())
    }

    fn move_sheet(&mut self, id: &str, to: usize) -> Result<(), Error> {
        let index = self.sheet_index(id)?;
        if to >= self.sheets.len() {
            return Err(Error::Bounds(
                "the destination is outside the workbook's sheet order",
            ));
        }
        let sheet = self.sheets.remove(index);
        self.sheets.insert(to, sheet);
        self.formulas.sheets_changed(&self.sheets);
        Ok(())
    }

    fn duplicate_sheet(&mut self, source: &str, id: String) -> Result<(), Error> {
        let index = self.sheet_index(source)?;
        self.check_new_id(&id)?;
        let name = self.copy_name(&self.sheets[index].name);
        let mut copy = self.sheets[index].clone();
        copy.id = id;
        copy.name = name;
        copy.hidden = false;
        self.sheets.insert(index + 1, copy);
        self.formulas.sheets_changed(&self.sheets);
        Ok(())
    }

    fn copy_name(&self, source: &str) -> String {
        const PREFIX: &str = "Copy of ";
        let mut n = 1_usize;
        loop {
            let suffix = if n == 1 {
                String::new()
            } else {
                format!(" {n}")
            };
            let max = MAX_SHEET_NAME_LEN - PREFIX.len() - suffix.len();
            let cut: String = source.chars().take(max).collect();
            let name = format!("{PREFIX}{}{suffix}", cut.trim_end_matches('\''));
            if !self.name_taken(&name, None) {
                return name;
            }
            n += 1;
        }
    }

    /// The sheets, in order.
    pub fn sheets(&self) -> Vec<SheetInfo> {
        self.sheets
            .iter()
            .map(|s| SheetInfo {
                id: s.id.clone(),
                name: s.name.clone(),
                color: s.color.clone(),
                hidden: s.hidden,
            })
            .collect()
    }

    /// The cells of a sheet that have an input, in row and then column order, and those that
    /// show a value an array formula spilled into them (with an empty input).
    ///
    /// # Errors
    ///
    /// [`Error::UnknownSheet`] when no sheet has the ID.
    pub fn cells(&self, sheet: &str) -> Result<Vec<CellView>, Error> {
        let sheet = self.sheet_index(sheet)?;
        let mut cells: Vec<CellView> = self.sheets[sheet]
            .cells
            .iter()
            .map(|(&at, input)| self.view(Place { sheet, at }, input))
            .collect();
        let spilled = self.formulas.spilled_cells(sheet);
        if !spilled.is_empty() {
            cells.extend(spilled.into_iter().map(|(at, value)| CellView {
                row: at.row,
                col: at.col,
                input: String::new(),
                value,
            }));
            cells.sort_by_key(|cell| (cell.row, cell.col));
        }
        Ok(cells)
    }

    /// One cell, or `None` when it is empty: no input and no spilled value.
    ///
    /// # Errors
    ///
    /// [`Error::UnknownSheet`] when no sheet has the ID, [`Error::OutOfBounds`] when the cell is
    /// outside the engine limits.
    pub fn cell(&self, sheet: &str, row: u32, col: u32) -> Result<Option<CellView>, Error> {
        let at = CellRef::new(row, col)?;
        let sheet = self.sheet_index(sheet)?;
        let place = Place { sheet, at };
        Ok(match self.sheets[sheet].cells.get(&at) {
            Some(input) => Some(self.view(place, input)),
            None => self.formulas.spilled(place).map(|value| CellView {
                row,
                col,
                input: String::new(),
                value,
            }),
        })
    }

    /// Applies an operation at a time: as [`Workbook::apply`], the formulas it works out seeing
    /// this time in `TODAY`, `NOW` and the random functions. Refused, it changes nothing, the
    /// clock included.
    ///
    /// # Errors
    ///
    /// Why the operation was refused.
    pub fn apply_at(&mut self, op: Op, clock: Clock) -> Result<(), Error> {
        let before = self.formulas.clock();
        self.formulas.keep_clock(Some(clock));
        let result = self.apply(op);
        if result.is_err() {
            self.formulas.keep_clock(before);
        }
        result
    }

    /// Sets the date and time that `TODAY`, `NOW` and the random functions see, and works out
    /// again the formulas that use them. The engine has no clock: the app gives it the time.
    /// This changes what formulas give, not the workbook, so it is not an operation.
    pub fn set_clock(&mut self, clock: Clock) {
        self.formulas.set_clock(&self.sheets, clock);
    }

    fn view(&self, place: Place, input: &str) -> CellView {
        CellView {
            row: place.at.row,
            col: place.at.col,
            input: input.to_owned(),
            value: self.formulas.value(place, input),
        }
    }

    /// A cell's format, empty when the cell has no attributes set.
    ///
    /// # Errors
    ///
    /// [`Error::UnknownSheet`] when no sheet has the ID, [`Error::OutOfBounds`] when the
    /// coordinate is outside the engine limits.
    pub fn format(&self, sheet: &str, row: u32, col: u32) -> Result<CellFormat, Error> {
        let at = CellRef::new(row, col)?;
        Ok(self
            .sheet(sheet)?
            .formats
            .get(at)
            .cloned()
            .unwrap_or_default())
    }

    /// Every cell with format attributes, in row and then column order.
    ///
    /// # Errors
    ///
    /// [`Error::UnknownSheet`] when no sheet has the ID.
    pub fn formats(&self, sheet: &str) -> Result<Vec<FormattedCell>, Error> {
        Ok(self.sheet(sheet)?.formats())
    }

    /// The horizontal and vertical border lines, each in row and then column order.
    ///
    /// # Errors
    ///
    /// [`Error::UnknownSheet`] when no sheet has the ID.
    pub fn borders(&self, sheet: &str) -> Result<BorderLines, Error> {
        Ok(self.sheet(sheet)?.borders())
    }

    /// The merged ranges, ordered by their top-left cells.
    ///
    /// # Errors
    ///
    /// [`Error::UnknownSheet`] when no sheet has the ID.
    pub fn merges(&self, sheet: &str) -> Result<Vec<Range>, Error> {
        Ok(self.sheet(sheet)?.merges.clone())
    }

    /// The size, dimension overrides, and frozen counts of a sheet.
    ///
    /// # Errors
    ///
    /// [`Error::UnknownSheet`] when no sheet has the ID.
    pub fn layout(&self, sheet: &str) -> Result<SheetLayout, Error> {
        Ok(self.sheet(sheet)?.layout())
    }

    fn check_new_id(&self, id: &str) -> Result<(), Error> {
        check_sheet_id(id)?;
        if self.sheets.iter().any(|s| s.id == id) {
            return Err(Error::DuplicateSheetId(id.to_owned()));
        }
        Ok(())
    }

    pub(crate) fn sheet(&self, id: &str) -> Result<&Sheet, Error> {
        self.sheets
            .iter()
            .find(|s| s.id == id)
            .ok_or_else(|| Error::UnknownSheet(id.to_owned()))
    }

    fn sheet_mut(&mut self, id: &str) -> Result<&mut Sheet, Error> {
        self.sheets
            .iter_mut()
            .find(|s| s.id == id)
            .ok_or_else(|| Error::UnknownSheet(id.to_owned()))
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
        if self.name_taken(name, except) {
            return Err(Error::DuplicateSheetName(name.to_owned()));
        }
        Ok(())
    }

    fn name_taken(&self, name: &str, except: Option<usize>) -> bool {
        let folded = name.to_lowercase();
        self.sheets
            .iter()
            .enumerate()
            .any(|(i, s)| Some(i) != except && s.name.to_lowercase() == folded)
    }
}

fn check_sheet_id(id: &str) -> Result<(), Error> {
    if id.is_empty() || id.chars().count() > MAX_SHEET_ID_LEN {
        return Err(Error::InvalidSheetId(id.to_owned()));
    }
    Ok(())
}
