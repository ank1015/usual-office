use serde::{Deserialize, Serialize};

use crate::objects::check_id;
use crate::sheet::Sheet;
use crate::structure::Move;
use crate::{CellRef, Error, Range, Workbook};

const MAX_LEVEL: u8 = 8;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub enum DataAxis {
    Rows,
    Columns,
}

impl DataAxis {
    pub(crate) fn orient(self, range: Range) -> Range {
        if self == Self::Columns {
            range.transpose()
        } else {
            range
        }
    }

    pub(crate) fn cell(self, row: u32, col: u32) -> CellRef {
        match self {
            Self::Rows => CellRef { row, col },
            Self::Columns => CellRef { row: col, col: row },
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OutlineGroup {
    pub id: String,
    pub axis: DataAxis,
    pub start: u32,
    pub end: u32,
    pub collapsed: bool,
}

fn levels(groups: &[OutlineGroup], axis: DataAxis) -> Result<Vec<(usize, u8)>, Error> {
    let mut ordered: Vec<_> = groups
        .iter()
        .enumerate()
        .filter(|(_, group)| group.axis == axis)
        .collect();
    ordered.sort_by_key(|(_, group)| (group.start, std::cmp::Reverse(group.end)));
    let mut open = Vec::new();
    let mut result = Vec::with_capacity(ordered.len());
    for (index, group) in ordered {
        while open.last().is_some_and(|&end| end < group.start) {
            open.pop();
        }
        if open.last().is_some_and(|&end| group.end > end) {
            return Err(Error::InvalidData(
                "outline groups must be disjoint or nested",
            ));
        }
        if open.len() >= usize::from(MAX_LEVEL) {
            return Err(Error::InvalidData(
                "outlines can have up to eight nested levels",
            ));
        }
        open.push(group.end);
        result.push((index, open.len() as u8));
    }
    Ok(result)
}

impl Sheet {
    pub(crate) fn refresh_outline(&mut self) {
        let collapsed = |axis| {
            self.outlines
                .iter()
                .filter(|group| group.axis == axis && group.collapsed)
                .map(|group| (group.start, group.end))
                .collect()
        };
        self.rows.set_outline_hidden(collapsed(DataAxis::Rows));
        self.columns
            .set_outline_hidden(collapsed(DataAxis::Columns));
    }

    pub(crate) fn clip_outline(&mut self) {
        self.outlines.retain_mut(|group| {
            let count = match group.axis {
                DataAxis::Rows => self.rows.count,
                DataAxis::Columns => self.columns.count,
            };
            group.end = group.end.min(count - 1);
            group.start <= group.end
        });
        self.refresh_outline();
    }

    pub(crate) fn move_outline(&mut self, change: Move) {
        if change.band.is_none() {
            let axis = if change.columns {
                DataAxis::Columns
            } else {
                DataAxis::Rows
            };
            self.outlines.retain_mut(|group| {
                if group.axis != axis {
                    return true;
                }
                let Some((start, end)) = change.shift.span(group.start, group.end) else {
                    return false;
                };
                group.start = start;
                group.end = end;
                true
            });
            self.clip_outline();
        }
    }
}

impl Workbook {
    /// The sheet's saved row and column groups.
    ///
    /// # Errors
    /// Returns an error for an unknown sheet.
    pub fn outline_groups(&self, sheet: &str) -> Result<&[OutlineGroup], Error> {
        Ok(&self.sheet(sheet)?.outlines)
    }

    pub(super) fn add_outline(&mut self, id: &str, group: OutlineGroup) -> Result<(), Error> {
        check_id(&group.id)?;
        let data = self.sheet_mut(id)?;
        let end = group.axis.orient(data.bounds()).end_row;
        if group.start > group.end || group.end > end {
            return Err(Error::Bounds(
                "an outline must cover existing rows or columns",
            ));
        }
        if data.outlines.iter().any(|existing| existing.id == group.id) {
            return Err(Error::DuplicateId {
                kind: "outline",
                id: group.id,
            });
        }
        let axis = group.axis;
        let mut groups = data.outlines.clone();
        groups.push(group);
        levels(&groups, axis)?;
        data.outlines = groups;
        data.refresh_outline();
        Ok(())
    }

    pub(super) fn edit_outline(
        &mut self,
        sheet: &str,
        id: &str,
        collapsed: Option<bool>,
    ) -> Result<(), Error> {
        let data = self.sheet_mut(sheet)?;
        let index = data
            .outlines
            .iter()
            .position(|group| group.id == id)
            .ok_or_else(|| Error::UnknownObject {
                kind: "outline",
                id: id.into(),
            })?;
        if let Some(collapsed) = collapsed {
            data.outlines[index].collapsed = collapsed;
        } else {
            data.outlines.remove(index);
        }
        data.refresh_outline();
        Ok(())
    }

    pub(super) fn outline_level(
        &mut self,
        sheet: &str,
        axis: DataAxis,
        level: u8,
    ) -> Result<(), Error> {
        if !(1..=MAX_LEVEL + 1).contains(&level) {
            return Err(Error::Bounds("an outline level must be from one to nine"));
        }
        let data = self.sheet_mut(sheet)?;
        for (index, depth) in levels(&data.outlines, axis)? {
            data.outlines[index].collapsed = depth >= level;
        }
        data.refresh_outline();
        Ok(())
    }
}
