//! Version 2 adds sheet properties and the state around each cell's input.

use serde::{Deserialize, Serialize};

use super::{CellV1 as Cell, FORMAT, VERSION, empty_workbook, invalid, read_cells};
use crate::range::Region;
use crate::sheet::Sheet;
use crate::{
    Border, BorderPatch, CellFormat, Change, Error, MergeHow, Op, Range, SheetLayout, Workbook,
};

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct FileV2 {
    format: String,
    version: u32,
    sheets: Vec<SheetV2>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct SheetV2 {
    id: String,
    name: String,
    color: Option<String>,
    hidden: bool,
    layout: SheetLayout,
    cells: Vec<Cell>,
    formats: Vec<Region<CellFormat>>,
    horizontal: Vec<Region<Border>>,
    vertical: Vec<Region<Border>>,
    merges: Vec<Range>,
}

impl From<&Workbook> for FileV2 {
    fn from(workbook: &Workbook) -> Self {
        Self {
            format: FORMAT.into(),
            version: VERSION,
            sheets: workbook.sheets.iter().map(SheetV2::from).collect(),
        }
    }
}

impl From<&Sheet> for SheetV2 {
    fn from(sheet: &Sheet) -> Self {
        Self {
            id: sheet.id.clone(),
            name: sheet.name.clone(),
            color: sheet.color.clone(),
            hidden: sheet.hidden,
            layout: sheet.layout(),
            cells: sheet
                .cells
                .iter()
                .map(|(at, input)| Cell {
                    row: at.row,
                    col: at.col,
                    input: input.clone(),
                })
                .collect(),
            formats: sheet.formats.0.clone(),
            horizontal: sheet.horizontal.0.clone(),
            vertical: sheet.vertical.0.clone(),
            merges: sheet.merges.clone(),
        }
    }
}

pub(super) fn read(json: serde_json::Value) -> Result<Workbook, Error> {
    let file: FileV2 = serde_json::from_value(json).map_err(invalid)?;
    let mut workbook = empty_workbook(file.sheets.is_empty())?;
    // Add all sheets visibly first; a hidden first sheet is valid if a later sheet is shown.
    let mut hidden = Vec::new();
    for sheet in file.sheets {
        read_sheet(&mut workbook, sheet, &mut hidden)?;
    }
    for sheet in hidden {
        workbook.apply(Op::HideSheet { sheet }).map_err(invalid)?;
    }
    Ok(workbook)
}

fn read_sheet(
    workbook: &mut Workbook,
    data: SheetV2,
    hidden: &mut Vec<String>,
) -> Result<(), Error> {
    let id = data.id;
    workbook
        .apply(Op::AddSheet {
            id: id.clone(),
            name: data.name,
        })
        .map_err(invalid)?;
    workbook
        .apply(Op::SetSheetColor {
            sheet: id.clone(),
            color: data.color,
        })
        .map_err(invalid)?;
    let rows = data.layout.row_count;
    let columns = data.layout.column_count;
    let resize = Op::SetSheetSize {
        sheet: id.clone(),
        rows,
        columns,
    };
    workbook.apply(resize.clone()).map_err(invalid)?;
    let sheet = workbook.sheet(&id).map_err(invalid)?;
    let bounds = sheet.bounds();
    let horizontal = sheet.horizontal_bounds();
    let vertical = sheet.vertical_bounds();
    if data
        .cells
        .iter()
        .any(|cell| cell.row >= rows || cell.col >= columns)
    {
        return Err(invalid("an input is outside the sheet"));
    }
    read_merges(workbook, &id, bounds, data.merges)?;
    // With the merges in place, an input in a covered cell is refused, not silently lost.
    read_cells(workbook, &id, data.cells)?;
    for Region { range, value } in data.formats {
        check_range(bounds, range)?;
        workbook
            .apply(Op::SetFormat {
                sheet: id.clone(),
                range,
                format: value.into(),
            })
            .map_err(invalid)?;
    }
    read_layout(workbook, &id, data.layout)?;
    for region in data.horizontal {
        check_range(horizontal, region.range)?;
        read_lines(workbook, &id, region, false, rows)?;
    }
    for region in data.vertical {
        check_range(vertical, region.range)?;
        read_lines(workbook, &id, region, true, columns)?;
    }
    // A saved run of inner border lines may include the outermost edge after a shrink. Replaying
    // it temporarily adds the cell on the other side of that edge; the resize keeps the line.
    workbook.apply(resize).map_err(invalid)?;
    if data.hidden {
        hidden.push(id);
    }
    Ok(())
}

fn check_range(bounds: Range, range: Range) -> Result<(), Error> {
    if range.start_row > range.end_row || range.start_col > range.end_col || !bounds.contains(range)
    {
        return Err(invalid("a range is reversed or outside the sheet"));
    }
    Ok(())
}

fn read_merges(
    workbook: &mut Workbook,
    id: &str,
    bounds: Range,
    merges: Vec<Range>,
) -> Result<(), Error> {
    for (index, range) in merges.into_iter().enumerate() {
        check_range(bounds, range)?;
        workbook
            .apply(Op::Merge {
                sheet: id.to_owned(),
                range,
                how: MergeHow::All,
            })
            .map_err(invalid)?;
        if workbook.sheet(id).map_err(invalid)?.merges.len() != index + 1 {
            return Err(invalid("the file has an overlapping or one-cell merge"));
        }
    }
    Ok(())
}

fn read_layout(workbook: &mut Workbook, id: &str, layout: SheetLayout) -> Result<(), Error> {
    for col in layout.columns {
        if col.col >= layout.column_count {
            return Err(invalid("a column override is outside the sheet"));
        }
        if let Some(width) = col.width {
            workbook
                .apply(Op::SetColumnWidth {
                    sheet: id.to_owned(),
                    start: col.col,
                    end: col.col,
                    width,
                })
                .map_err(invalid)?;
        }
        if col.hidden == Some(true) {
            workbook
                .apply(Op::HideColumns {
                    sheet: id.to_owned(),
                    start: col.col,
                    end: col.col,
                })
                .map_err(invalid)?;
        }
    }
    for row in layout.rows {
        if row.row >= layout.row_count {
            return Err(invalid("a row override is outside the sheet"));
        }
        if let Some(height) = row.height {
            workbook
                .apply(Op::SetRowHeight {
                    sheet: id.to_owned(),
                    start: row.row,
                    end: row.row,
                    height,
                })
                .map_err(invalid)?;
        }
        if row.hidden == Some(true) {
            workbook
                .apply(Op::HideRows {
                    sheet: id.to_owned(),
                    start: row.row,
                    end: row.row,
                })
                .map_err(invalid)?;
        }
    }
    workbook
        .apply(Op::Freeze {
            sheet: id.to_owned(),
            rows: layout.frozen_rows,
            columns: layout.frozen_columns,
        })
        .map_err(invalid)
}

fn read_lines(
    workbook: &mut Workbook,
    id: &str,
    region: Region<Border>,
    vertical: bool,
    count: u32,
) -> Result<(), Error> {
    let mut range = if vertical {
        region.range.transpose()
    } else {
        region.range
    };
    let mut patch = BorderPatch::default();
    let change = Change::Set(region.value);
    if range.start_row != range.end_row {
        // Multiple lines in one rectangle come only from inner borders.
        range.start_row = range
            .start_row
            .checked_sub(1)
            .ok_or_else(|| invalid("an inner border is on the first edge"))?;
        if vertical {
            patch.inner_vertical = change;
        } else {
            patch.inner_horizontal = change;
        }
    } else if range.start_row == count {
        range.start_row -= 1;
        range.end_row -= 1;
        if vertical {
            patch.right = change;
        } else {
            patch.bottom = change;
        }
    } else if vertical {
        patch.left = change;
    } else {
        patch.top = change;
    }
    if vertical {
        range = range.transpose();
    }
    workbook
        .apply(Op::SetBorders {
            sheet: id.to_owned(),
            range,
            borders: patch,
        })
        .map_err(invalid)
}
