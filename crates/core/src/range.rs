//! Inclusive, zero-based rectangles used by sheet operations and sparse regions.

use serde::{Deserialize, Serialize};

use crate::{CellRef, Error};

/// A rectangle of cells. Both ends are included.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Range {
    #[serde(deserialize_with = "crate::op::whole_number")]
    pub start_row: u32,
    #[serde(deserialize_with = "crate::op::whole_number")]
    pub start_col: u32,
    #[serde(deserialize_with = "crate::op::whole_number")]
    pub end_row: u32,
    #[serde(deserialize_with = "crate::op::whole_number")]
    pub end_col: u32,
}

impl Range {
    pub(crate) fn check(self) -> Result<(), Error> {
        CellRef::new(self.end_row, self.end_col)?;
        if self.start_row > self.end_row || self.start_col > self.end_col {
            return Err(Error::Bounds("a range must start before or at its end"));
        }
        Ok(())
    }

    pub(crate) fn from_size(rows: u32, cols: u32) -> Self {
        Self {
            start_row: 0,
            start_col: 0,
            end_row: rows - 1,
            end_col: cols - 1,
        }
    }

    pub(crate) fn has(self, at: CellRef) -> bool {
        (self.start_row..=self.end_row).contains(&at.row)
            && (self.start_col..=self.end_col).contains(&at.col)
    }

    pub(crate) fn contains(self, other: Self) -> bool {
        self.start_row <= other.start_row
            && self.start_col <= other.start_col
            && self.end_row >= other.end_row
            && self.end_col >= other.end_col
    }

    pub(crate) fn intersection(self, other: Self) -> Option<Self> {
        let inside = Self {
            start_row: self.start_row.max(other.start_row),
            start_col: self.start_col.max(other.start_col),
            end_row: self.end_row.min(other.end_row),
            end_col: self.end_col.min(other.end_col),
        };
        (inside.start_row <= inside.end_row && inside.start_col <= inside.end_col).then_some(inside)
    }

    pub(crate) fn is_single_cell(self) -> bool {
        self.start_row == self.end_row && self.start_col == self.end_col
    }

    pub(crate) fn transpose(self) -> Self {
        Self {
            start_row: self.start_col,
            start_col: self.start_row,
            end_row: self.end_col,
            end_col: self.end_row,
        }
    }

    /// Parts of this range outside `inside`, which must be its intersection with another range.
    pub(crate) fn around(self, inside: Self) -> impl Iterator<Item = Self> {
        [
            (self.start_row < inside.start_row).then(|| Self {
                end_row: inside.start_row - 1,
                ..self
            }),
            (inside.end_row < self.end_row).then(|| Self {
                start_row: inside.end_row + 1,
                ..self
            }),
            (self.start_col < inside.start_col).then(|| Self {
                start_row: inside.start_row,
                end_row: inside.end_row,
                end_col: inside.start_col - 1,
                ..self
            }),
            (inside.end_col < self.end_col).then(|| Self {
                start_row: inside.start_row,
                end_row: inside.end_row,
                start_col: inside.end_col + 1,
                ..self
            }),
        ]
        .into_iter()
        .flatten()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Region<T> {
    pub(crate) range: Range,
    pub(crate) value: T,
}

/// Disjoint rectangles with one value each, sorted by top-left cell. An operation on a whole
/// sheet need not allocate a record per cell or edge. Only the public list reads expand them.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Regions<T>(pub(crate) Vec<Region<T>>);

impl<T> Default for Regions<T> {
    fn default() -> Self {
        Self(Vec::new())
    }
}

impl<T: Clone> Regions<T> {
    pub(crate) fn get(&self, at: CellRef) -> Option<&T> {
        self.0.iter().find(|r| r.range.has(at)).map(|r| &r.value)
    }

    pub(crate) fn clip(&mut self, bounds: Range) {
        self.0.retain_mut(|r| {
            if let Some(inside) = r.range.intersection(bounds) {
                r.range = inside;
                true
            } else {
                false
            }
        });
    }

    pub(crate) fn set(&mut self, range: Range, value: Option<T>) {
        self.edit(range, |_| None, |_| {});
        if let Some(value) = value {
            let index = self.0.partition_point(|r| r.range < range);
            self.0.insert(index, Region { range, value });
        }
    }

    pub(crate) fn patch(&mut self, range: Range, patch: impl Fn(&T) -> Option<T>, fill: Option<T>) {
        let mut uncovered = if fill.is_some() { vec![range] } else { vec![] };
        let mut remainder = Vec::new();
        self.edit(range, patch, |inside| {
            for region in uncovered.drain(..) {
                if let Some(overlap) = region.intersection(inside) {
                    remainder.extend(region.around(overlap));
                } else {
                    remainder.push(region);
                }
            }
            std::mem::swap(&mut uncovered, &mut remainder);
        });
        if let Some(value) = fill {
            self.0.extend(uncovered.into_iter().map(|range| Region {
                range,
                value: value.clone(),
            }));
            self.0.sort_unstable_by_key(|r| r.range);
        }
    }

    fn edit(&mut self, range: Range, patch: impl Fn(&T) -> Option<T>, mut hit: impl FnMut(Range)) {
        let old = std::mem::take(&mut self.0);
        self.0.reserve(old.len());
        for region in old {
            let Some(inside) = region.range.intersection(range) else {
                self.0.push(region);
                continue;
            };
            hit(inside);
            self.0
                .extend(region.range.around(inside).map(|range| Region {
                    range,
                    value: region.value.clone(),
                }));
            if let Some(value) = patch(&region.value) {
                self.0.push(Region {
                    range: inside,
                    value,
                });
            }
        }
        self.0.sort_unstable_by_key(|r| r.range);
    }

    pub(crate) fn entries(&self) -> Vec<(CellRef, T)> {
        let mut entries = Vec::new();
        for Region { range, value } in &self.0 {
            for row in range.start_row..=range.end_row {
                for col in range.start_col..=range.end_col {
                    entries.push((CellRef { row, col }, value.clone()));
                }
            }
        }
        entries.sort_unstable_by_key(|(at, _)| *at);
        entries
    }
}
