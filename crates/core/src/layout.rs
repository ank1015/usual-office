//! Sheet size, sparse dimension overrides, and frozen panes.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::Error;

pub(crate) const DEFAULT_ROWS: u32 = 1000;
pub(crate) const DEFAULT_COLS: u32 = 26;
pub(crate) const MAX_FROZEN: u32 = 100;

/// Size and dimension overrides for one sheet. Unlisted rows are 21 pixels high and
/// unlisted columns are 100 pixels wide. Hidden entries do not change those defaults.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SheetLayout {
    pub row_count: u32,
    pub column_count: u32,
    pub columns: Vec<ColumnLayout>,
    pub rows: Vec<RowLayout>,
    pub frozen_rows: u32,
    pub frozen_columns: u32,
}

/// Overrides for one column.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(deny_unknown_fields)]
pub struct ColumnLayout {
    pub col: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hidden: Option<bool>,
}

/// Overrides for one row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(deny_unknown_fields)]
pub struct RowLayout {
    pub row: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hidden: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Axis {
    pub(crate) count: u32,
    pub(crate) frozen: u32,
    overrides: BTreeMap<u32, Dimension>,
}

#[derive(Debug, Default, Clone, PartialEq, Eq)]
struct Dimension {
    pixels: Option<u32>,
    hidden: bool,
}

#[derive(Clone, Copy)]
pub(crate) enum AxisEdit {
    Resize(u32),
    Hide,
    Show,
}

impl Axis {
    pub(crate) fn new(count: u32) -> Self {
        Self {
            count,
            frozen: 0,
            overrides: BTreeMap::new(),
        }
    }

    pub(crate) fn grow(&mut self, count: u32) {
        self.count = self.count.max(count);
    }

    pub(crate) fn resize(&mut self, count: u32) {
        if count < self.count {
            self.overrides.retain(|&index, _| index < count);
            self.frozen = self.frozen.min(count);
        }
        self.count = count;
    }

    pub(crate) fn edit(
        &mut self,
        start: u32,
        end: u32,
        limit: u32,
        edit: AxisEdit,
    ) -> Result<(), Error> {
        if start > end || end >= limit {
            return Err(Error::Bounds(
                "the row or column range is outside the engine limits or reversed",
            ));
        }
        match edit {
            AxisEdit::Resize(pixels) => {
                if !(2..=2000).contains(&pixels) {
                    return Err(Error::Bounds(
                        "a row height or column width must be from 2 to 2000 pixels",
                    ));
                }
                self.grow(end + 1);
                for index in start..=end {
                    self.overrides.entry(index).or_default().pixels = Some(pixels);
                }
            }
            AxisEdit::Hide => {
                self.grow(end + 1);
                for index in start..=end {
                    self.overrides.entry(index).or_default().hidden = true;
                }
            }
            AxisEdit::Show => self.overrides.retain(|&index, dim| {
                if (start..=end).contains(&index) {
                    dim.hidden = false;
                }
                dim.pixels.is_some() || dim.hidden
            }),
        }
        Ok(())
    }

    pub(crate) fn rows(&self) -> Vec<RowLayout> {
        self.overrides
            .iter()
            .map(|(&row, dim)| RowLayout {
                row,
                height: dim.pixels,
                hidden: dim.hidden.then_some(true),
            })
            .collect()
    }

    pub(crate) fn columns(&self) -> Vec<ColumnLayout> {
        self.overrides
            .iter()
            .map(|(&col, dim)| ColumnLayout {
                col,
                width: dim.pixels,
                hidden: dim.hidden.then_some(true),
            })
            .collect()
    }
}
