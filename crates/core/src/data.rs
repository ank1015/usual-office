//! Spreadsheet data commands and their previews.

mod flash;
mod outline;
mod text;
mod validation;

pub use outline::{DataAxis, OutlineGroup};
pub use text::{DataWrite, SplitDelimiter, SplitTextPreview};
pub(crate) use validation::ValidationRegions;
pub use validation::{
    DataValidation, ValidationAlert, ValidationAlertStyle, ValidationBound, ValidationComparison,
    ValidationCriteria, ValidationList, ValidationMessage, ValidationOperator, ValidationResult,
};

use serde::{Deserialize, Serialize};

use crate::{CellRef, Error, Op, Range, Value, Workbook};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub struct ValidationRangeSource {
    pub sheet: String,
    pub range: Range,
}

impl Workbook {
    pub(crate) fn data_value(&self, sheet: usize, at: CellRef) -> Value {
        self.formulas
            .spilled(crate::formula::Place { sheet, at })
            .unwrap_or_else(|| self.value_at(sheet, at))
    }

    pub(crate) fn apply_data(&mut self, op: Op) -> Result<(), Error> {
        match op {
            Op::SortData {
                sheet,
                range,
                options,
            } => self.sort_data(&sheet, range, options),
            Op::RemoveDuplicates {
                sheet,
                range,
                columns,
                has_header,
            } => self.remove_duplicates(&sheet, range, &columns, has_header),
            Op::SetDataValidation { sheet, range, rule } => {
                self.set_data_validation(&sheet, range, rule)
            }
            Op::SplitTextToColumns {
                sheet,
                range,
                delimiters,
                overwrite,
            } => {
                let preview = self.split_text_preview(&sheet, range, &delimiters)?;
                if preview.conflict.is_some() && !overwrite {
                    return Err(Error::InvalidData(
                        "splitting would overwrite an existing cell",
                    ));
                }
                self.apply_data_writes(&sheet, preview.writes, false)
            }
            Op::FlashFill {
                sheet,
                source,
                output_column,
            } => {
                let writes = self.flash_fill_preview(&sheet, source, output_column)?;
                self.apply_data_writes(&sheet, writes, true)
            }
            Op::AddOutlineGroup { sheet, group } => self.add_outline(&sheet, group),
            Op::RemoveOutlineGroup { sheet, id } => self.edit_outline(&sheet, &id, None),
            Op::SetOutlineCollapsed {
                sheet,
                id,
                collapsed,
            } => self.edit_outline(&sheet, &id, Some(collapsed)),
            Op::SetOutlineLevel { sheet, axis, level } => self.outline_level(&sheet, axis, level),
            op => self.apply_object(op),
        }
    }

    fn apply_data_writes(
        &mut self,
        sheet: &str,
        writes: Vec<DataWrite>,
        plain: bool,
    ) -> Result<(), Error> {
        let mut next = self.clone();
        for DataWrite {
            at: CellRef { row, col },
            mut text,
        } in writes
        {
            // Flash Fill writes text. Splitting still uses ordinary number/date entry.
            if !text.is_empty() && (plain || text.starts_with(['=', '\''])) {
                text.insert(0, '\'');
            }
            next.set_cell(sheet, row, col, text)?;
        }
        *self = next;
        Ok(())
    }
}
