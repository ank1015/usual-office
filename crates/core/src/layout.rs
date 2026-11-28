//! Sheet size, sparse dimension overrides, and frozen panes.

use std::{borrow::Cow, collections::BTreeMap};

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
    outline_hidden: Vec<(u32, u32)>,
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
            outline_hidden: Vec::new(),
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

    /// `count` new rows (or columns) before `at`, of the default size and shown. Inserted among
    /// the frozen ones, they are frozen too.
    pub(crate) fn insert(&mut self, at: u32, count: u32) {
        self.overrides = std::mem::take(&mut self.overrides)
            .into_iter()
            .map(|(index, dim)| (if index >= at { index + count } else { index }, dim))
            .collect();
        if at < self.frozen {
            self.frozen = (self.frozen + count).min(MAX_FROZEN);
        }
        self.count += count;
    }

    /// Takes out the rows (or columns) from `start` to `end`. One is always left.
    pub(crate) fn delete(&mut self, start: u32, end: u32) {
        let n = end - start + 1;
        self.overrides = std::mem::take(&mut self.overrides)
            .into_iter()
            .filter(|&(index, _)| !(start..=end).contains(&index))
            .map(|(index, dim)| (if index > end { index - n } else { index }, dim))
            .collect();
        let frozen_deleted = self.frozen.min(end + 1).saturating_sub(start);
        self.frozen -= frozen_deleted;
        self.count = self.count.saturating_sub(n).max(1);
        self.frozen = self.frozen.min(self.count);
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

    pub(crate) fn is_hidden(&self, index: u32) -> bool {
        self.is_outline_hidden(index) || self.overrides.get(&index).is_some_and(|dim| dim.hidden)
    }

    pub(crate) fn set_outline_hidden(&mut self, mut spans: Vec<(u32, u32)>) {
        spans.sort_unstable();
        self.outline_hidden.clear();
        for (start, end) in spans {
            if let Some(last) = self.outline_hidden.last_mut()
                && start <= last.1 + 1
            {
                last.1 = last.1.max(end);
            } else {
                self.outline_hidden.push((start, end));
            }
        }
    }

    fn is_outline_hidden(&self, index: u32) -> bool {
        let span = self.outline_hidden.partition_point(|&(_, end)| end < index);
        self.outline_hidden
            .get(span)
            .is_some_and(|&(start, _)| start <= index)
    }

    fn described(&self, outline: bool) -> Cow<'_, BTreeMap<u32, Dimension>> {
        if !outline || self.outline_hidden.is_empty() {
            return Cow::Borrowed(&self.overrides);
        }
        let mut entries = self.overrides.clone();
        for &(start, end) in &self.outline_hidden {
            for index in start..=end {
                entries.entry(index).or_default().hidden = true;
            }
        }
        Cow::Owned(entries)
    }

    pub(crate) fn visible_pixels(&self, index: u32, default: u32) -> Option<f64> {
        if self.is_outline_hidden(index) {
            return None;
        }
        match self.overrides.get(&index) {
            Some(dim) if dim.hidden => None,
            dim => Some(f64::from(dim.and_then(|d| d.pixels).unwrap_or(default))),
        }
    }

    pub(crate) fn rows(&self, outline: bool) -> Vec<RowLayout> {
        self.described(outline)
            .iter()
            .map(|(&row, dim)| RowLayout {
                row,
                height: dim.pixels,
                hidden: dim.hidden.then_some(true),
            })
            .collect()
    }

    pub(crate) fn columns(&self, outline: bool) -> Vec<ColumnLayout> {
        self.described(outline)
            .iter()
            .map(|(&col, dim)| ColumnLayout {
                col,
                width: dim.pixels,
                hidden: dim.hidden.then_some(true),
            })
            .collect()
    }
}
