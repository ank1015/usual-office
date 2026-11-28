//! Sorting a range's rows, as Sheets' Sort range does.

use std::cmp::Ordering;
use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::range::{Region, Regions};
use crate::sheet::Sheet;
use crate::{CellRef, Error, MAX_INPUT_LEN, Range, Value, Workbook, translate_formula};

/// One column to sort by. Later keys decide between rows the earlier ones find equal.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SortKey {
    /// The sheet's column (not the column's place in the range).
    #[serde(deserialize_with = "crate::op::whole_number")]
    pub column: u32,
    /// A to Z (smallest first); false for Z to A.
    pub ascending: bool,
}

/// Sheets' order, A to Z: numbers (and so dates), then text without case, then FALSE and
/// TRUE, then errors; empty cells (and empty text) last whichever way the sort goes.
fn compare(a: &Value, b: &Value, ascending: bool) -> Ordering {
    let rank = |v: &Value| match v {
        Value::Number(_) => 0,
        Value::Text(t) if !t.is_empty() => 1,
        Value::Bool(_) => 2,
        Value::Error(_) => 3,
        Value::Text(_) | Value::Empty => 4,
    };
    let (ra, rb) = (rank(a), rank(b));
    if ra == 4 || rb == 4 {
        return ra.cmp(&rb);
    }
    let order = ra.cmp(&rb).then_with(|| match (a, b) {
        (Value::Number(x), Value::Number(y)) => x.total_cmp(y),
        (Value::Text(x), Value::Text(y)) => x.to_lowercase().cmp(&y.to_lowercase()),
        (Value::Bool(x), Value::Bool(y)) => x.cmp(y),
        _ => Ordering::Equal,
    });
    if ascending { order } else { order.reverse() }
}

impl Workbook {
    pub(super) fn sort_range(
        &mut self,
        sheet: &str,
        range: Range,
        keys: &[SortKey],
        has_header: bool,
    ) -> Result<(), Error> {
        let index = self.sheet_index(sheet)?;
        range.check()?;
        let data = &self.sheets[index];
        if !data.bounds().contains(range) {
            return Err(Error::Bounds("the range to sort must be on the sheet"));
        }
        if keys.is_empty() {
            return Err(Error::InvalidFilter("a sort needs at least one column"));
        }
        if keys
            .iter()
            .any(|k| !(range.start_col..=range.end_col).contains(&k.column))
        {
            return Err(Error::InvalidFilter(
                "a sort's columns must be in the range sorted",
            ));
        }
        let first = range.start_row + u32::from(has_header);
        if first > range.end_row {
            return Ok(());
        }
        let block = Range {
            start_row: first,
            ..range
        };
        if data.merges.iter().any(|m| {
            m.intersection(block).is_some() && (m.start_row != m.end_row || !block.contains(*m))
        }) {
            return Err(Error::InvalidFilter(
                "a range with cells merged across rows, or partly in it, cannot be sorted",
            ));
        }
        let mut rows: Vec<(u32, Vec<Value>)> = (first..=range.end_row)
            .map(|row| {
                let values = keys
                    .iter()
                    .map(|k| self.value_at(index, CellRef { row, col: k.column }))
                    .collect();
                (row, values)
            })
            .collect();
        // Stable: rows the keys find equal keep their order.
        rows.sort_by(|(_, a), (_, b)| {
            keys.iter()
                .enumerate()
                .map(|(i, k)| compare(&a[i], &b[i], k.ascending))
                .find(|o| o.is_ne())
                .unwrap_or(Ordering::Equal)
        });
        let sources: Vec<u32> = rows.into_iter().map(|(row, _)| row).collect();
        if sources.iter().copied().eq(first..=range.end_row) {
            return Ok(());
        }
        let mut dest = vec![0; sources.len()];
        for (i, &source) in sources.iter().enumerate() {
            dest[(source - first) as usize] = first + i as u32;
        }
        let to = |row: u32| dest[(row - first) as usize];
        // A formula moved by the sort is translated as if copied there, as Sheets does.
        let mut inputs = BTreeMap::new();
        for (&at, input) in data.cells.range(CellRef { row: first, col: 0 }..) {
            if at.row > range.end_row {
                break;
            }
            if !block.has(at) {
                continue;
            }
            let row = to(at.row);
            let input = if input.starts_with('=') {
                let moved = translate_formula(input, i64::from(row) - i64::from(at.row), 0);
                let len = moved.chars().count();
                if len > MAX_INPUT_LEN {
                    return Err(Error::InputTooLong { len });
                }
                moved
            } else {
                input.clone()
            };
            inputs.insert(CellRef { row, col: at.col }, input);
        }
        self.sheets[index].sort_rows(block, &to, inputs);
        self.formulas.sheets_changed(&self.sheets);
        Ok(())
    }

    pub(super) fn sort_filter(
        &mut self,
        sheet: &str,
        column: u32,
        ascending: bool,
    ) -> Result<(), Error> {
        let index = self.sheet_index(sheet)?;
        let range = self.sheets[index]
            .objects
            .filter
            .as_ref()
            .ok_or(Error::NoFilter)?
            .range;
        let key = SortKey { column, ascending };
        self.sort_range(sheet, range, &[key], true)?;
        if let Some(filter) = &mut self.sheets[index].objects.filter {
            filter.sort = Some(key);
        }
        Ok(())
    }

    pub(crate) fn reapply_filter(&mut self, sheet: &str) -> Result<(), Error> {
        let filter = self
            .sheet(sheet)?
            .objects
            .filter
            .as_ref()
            .ok_or(Error::NoFilter)?;
        if let Some(key) = filter.sort {
            self.sort_filter(sheet, key.column, key.ascending)?;
        }
        Ok(())
    }
}

impl Sheet {
    /// Moves the rows of `block` to where `to` says, with their cells' inputs (given, already
    /// moved), links, comments, formats, side borders and one-row merges. Lines between the
    /// rows, and around the block, stay where they are.
    fn sort_rows(
        &mut self,
        block: Range,
        to: &dyn Fn(u32) -> u32,
        inputs: BTreeMap<CellRef, String>,
    ) {
        self.cells.retain(|&at, _| !block.has(at));
        self.cells.extend(inputs);
        let moved = |at: CellRef| {
            if block.has(at) {
                CellRef {
                    row: to(at.row),
                    col: at.col,
                }
            } else {
                at
            }
        };
        self.objects.links = std::mem::take(&mut self.objects.links)
            .into_iter()
            .map(|(at, url)| (moved(at), url))
            .collect();
        self.objects.insert.sort_pictures(moved);
        self.objects.notes = std::mem::take(&mut self.objects.notes)
            .into_iter()
            .map(|(at, text)| (moved(at), text))
            .collect();
        for thread in &mut self.objects.comments {
            let at = moved(CellRef {
                row: thread.row,
                col: thread.col,
            });
            thread.row = at.row;
        }
        for merge in &mut self.merges {
            if block.contains(*merge) {
                merge.start_row = to(merge.start_row);
                merge.end_row = merge.start_row;
            }
        }
        self.merges.sort_unstable();
        permute_rows(&mut self.formats, block, to);
        let sides = Range {
            end_col: block.end_col + 1,
            ..block
        };
        permute_rows(&mut self.vertical, sides, to);
    }
}

/// Moves each row of `block` in `regions` to the row `to` gives it.
fn permute_rows<T: Clone>(regions: &mut Regions<T>, block: Range, to: &dyn Fn(u32) -> u32) {
    let mut pieces = Vec::new();
    for region in &regions.0 {
        if let Some(inside) = region.range.intersection(block) {
            for row in inside.start_row..=inside.end_row {
                let row = to(row);
                pieces.push(Region {
                    range: Range {
                        start_row: row,
                        end_row: row,
                        ..inside
                    },
                    value: region.value.clone(),
                });
            }
        }
    }
    regions.set(block, None);
    regions.0.extend(pieces);
    regions.0.sort_unstable_by_key(|r| r.range);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::FormulaError;

    #[test]
    fn sheets_order_numbers_text_booleans_errors_then_empty() {
        let mut values = vec![
            Value::Empty,
            Value::Bool(true),
            Value::Text("b".into()),
            Value::Error(FormulaError::Value),
            Value::Number(10.0),
            Value::Text("A".into()),
            Value::Bool(false),
            Value::Text(String::new()),
            Value::Number(-1.0),
        ];
        values.sort_by(|a, b| compare(a, b, true));
        assert_eq!(
            values,
            [
                Value::Number(-1.0),
                Value::Number(10.0),
                Value::Text("A".into()),
                Value::Text("b".into()),
                Value::Bool(false),
                Value::Bool(true),
                Value::Error(FormulaError::Value),
                Value::Empty,
                Value::Text(String::new()),
            ]
        );
        values.sort_by(|a, b| compare(a, b, false));
        assert_eq!(values[0], Value::Error(FormulaError::Value));
        assert_eq!(values[6], Value::Number(-1.0));
        assert!(matches!(values[7], Value::Empty | Value::Text(_)));
    }
}
