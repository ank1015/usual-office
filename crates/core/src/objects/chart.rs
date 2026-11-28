//! Charts: objects floating over a sheet, anchored at a cell, drawing data from ranges of the
//! workbook. The engine keeps their spec and resolves their data (`chartData`); the app draws.

use serde::{Deserialize, Serialize};

use super::{check_id, value_text};
use crate::format::normalize_color;
use crate::{CellRef, Error, Range, Value, Workbook};

/// A chart on a sheet.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Chart {
    /// Unique among the workbook's charts.
    pub id: String,
    pub spec: ChartSpec,
    /// Where its top-left corner is.
    pub anchor: ChartAnchor,
    /// In pixels.
    pub width: u32,
    /// In pixels.
    pub height: u32,
}

/// Where a chart's top-left corner is: `dx` and `dy` pixels right of and below the top-left
/// corner of the cell at `row`, `col`. It moves with that cell when rows and columns are
/// inserted or deleted; when the cell is deleted, it goes to the first row (or column) after
/// the deleted ones.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChartAnchor {
    #[serde(deserialize_with = "crate::op::whole_number")]
    pub row: u32,
    #[serde(deserialize_with = "crate::op::whole_number")]
    pub col: u32,
    #[serde(deserialize_with = "crate::op::whole_number")]
    pub dx: u32,
    #[serde(deserialize_with = "crate::op::whole_number")]
    pub dy: u32,
}

/// What a chart shows and how, as Sheets' chart editor sets it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChartSpec {
    pub kind: ChartKind,
    /// For column, bar, area and line charts: none, stacked, or stacked to 100%.
    #[serde(default)]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub stacking: Stacking,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub subtitle: Option<String>,
    /// The horizontal axis's title (for a bar chart, the axis of the labels is vertical).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub x_axis_title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub y_axis_title: Option<String>,
    #[serde(default)]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub legend: LegendPosition,
    /// The labels (Sheets' X-axis, a pie's slices; a scatter chart's x values), one row or
    /// one column of cells.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub labels: Option<DataRange>,
    /// The series, each one row or one column of cells. A pie or doughnut draws the first.
    pub series: Vec<ChartSeries>,
    /// Sheets' "Use row 1 as headers": the first cell of each range is a header, not data;
    /// a series' header is its name.
    #[serde(default)]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub header: bool,
    /// Sheets' "Plot hidden data": without it, rows and columns hidden (by hand or by the
    /// sheet's filter) are left out of the data.
    #[serde(default)]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub include_hidden: bool,
    /// The chart's background, `#rrggbb`; white when absent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub background: Option<String>,
}

/// Sheets' common chart types.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub enum ChartKind {
    Column,
    Bar,
    Line,
    Area,
    Pie,
    Doughnut,
    Scatter,
    /// Each series a column, line or area (see [`ChartSeries::kind`]).
    Combo,
}

/// How a chart's series stack.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub enum Stacking {
    #[default]
    None,
    Stacked,
    /// Stacked, each label's total drawn as 100%.
    Percent,
}

/// Where the legend is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub enum LegendPosition {
    #[default]
    Auto,
    Top,
    Bottom,
    Left,
    Right,
    Inside,
    None,
}

/// How a combo chart draws one series.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub enum SeriesKind {
    Column,
    Line,
    Area,
}

/// Cells of a sheet in the workbook (not necessarily the chart's).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DataRange {
    /// The sheet's ID.
    pub sheet: String,
    pub range: Range,
}

/// One series of a chart.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChartSeries {
    pub range: DataRange,
    /// `#rrggbb`; the app's palette when absent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub color: Option<String>,
    /// For a combo chart: how this series is drawn. Absent, the first series is columns and
    /// the others lines, as in Sheets.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub kind: Option<SeriesKind>,
    /// Drawn against an axis on the right.
    #[serde(default)]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub right_axis: bool,
}

/// A chart's data, read from the workbook: what the app draws.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub struct ChartData {
    /// One per point, as text: the labels' cells, or 1, 2, 3... when the chart has none.
    pub labels: Vec<String>,
    /// One per point: the labels' cells that are numbers (a scatter chart's x values).
    pub x: Vec<Option<f64>>,
    pub series: Vec<SeriesData>,
}

/// One series' data. Its values line up with the labels.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub struct SeriesData {
    /// Its header, with `header`; absent otherwise.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub name: Option<String>,
    /// One per point: the cell's number, or `null` for a cell that is not a number (a gap).
    pub values: Vec<Option<f64>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub color: Option<String>,
    /// For a combo chart, how it is drawn (decided, never absent); absent for the others.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub kind: Option<SeriesKind>,
    pub right_axis: bool,
}

/// The largest chart, in pixels either way.
const MAX_CHART_SIZE: u32 = 10_000;
/// The most series a chart has.
const MAX_SERIES: usize = 256;
/// The longest title a chart keeps.
const MAX_TITLE_LEN: usize = 1000;

impl ChartSpec {
    pub(crate) fn normalize(&mut self, workbook: &Workbook) -> Result<(), Error> {
        for title in [
            &self.title,
            &self.subtitle,
            &self.x_axis_title,
            &self.y_axis_title,
        ]
        .into_iter()
        .flatten()
        {
            if title.chars().count() > MAX_TITLE_LEN {
                return Err(Error::InvalidChart(
                    "a chart's title is at most 1000 characters",
                ));
            }
        }
        if self.series.len() > MAX_SERIES {
            return Err(Error::InvalidChart("a chart has at most 256 series"));
        }
        if let Some(labels) = &self.labels {
            check_data_range(workbook, labels)?;
        }
        for series in &mut self.series {
            check_data_range(workbook, &series.range)?;
            if let Some(color) = &mut series.color {
                normalize_color(color)?;
            }
        }
        if let Some(color) = &mut self.background {
            normalize_color(color)?;
        }
        Ok(())
    }
}

fn check_data_range(workbook: &Workbook, data: &DataRange) -> Result<(), Error> {
    workbook.sheet(&data.sheet)?;
    data.range.check()?;
    let r = data.range;
    if r.start_row != r.end_row && r.start_col != r.end_col {
        return Err(Error::InvalidChart(
            "a chart's range is one row or one column of cells",
        ));
    }
    Ok(())
}

fn check_place(
    workbook: &Workbook,
    sheet: usize,
    anchor: ChartAnchor,
    width: u32,
    height: u32,
) -> Result<(), Error> {
    if !workbook.sheets[sheet].bounds().has(CellRef {
        row: anchor.row,
        col: anchor.col,
    }) {
        return Err(Error::Bounds(
            "a chart's anchor must be a cell of the sheet",
        ));
    }
    if !(1..=MAX_CHART_SIZE).contains(&width) || !(1..=MAX_CHART_SIZE).contains(&height) {
        return Err(Error::InvalidChart(
            "a chart is 1 to 10000 pixels wide and high",
        ));
    }
    if anchor.dx > MAX_CHART_SIZE || anchor.dy > MAX_CHART_SIZE {
        return Err(Error::InvalidChart(
            "a chart's offset from its cell is at most 10000 pixels",
        ));
    }
    Ok(())
}

/// Where a chart is: its sheet and its place in the sheet's charts.
#[derive(Clone, Copy)]
struct Found {
    sheet: usize,
    chart: usize,
}

impl Workbook {
    fn find_chart(&self, id: &str) -> Result<Found, Error> {
        self.sheets
            .iter()
            .enumerate()
            .find_map(|(sheet, data)| {
                data.objects
                    .charts
                    .iter()
                    .position(|c| c.id == id)
                    .map(|chart| Found { sheet, chart })
            })
            .ok_or_else(|| Error::UnknownObject {
                kind: "chart",
                id: id.to_owned(),
            })
    }

    pub(crate) fn check_new_chart_id(&self, id: &str) -> Result<(), Error> {
        check_id(id)?;
        if self.find_chart(id).is_ok() {
            return Err(Error::DuplicateId {
                kind: "chart",
                id: id.to_owned(),
            });
        }
        Ok(())
    }

    pub(super) fn add_chart(&mut self, sheet: &str, mut chart: Chart) -> Result<(), Error> {
        let index = self.sheet_index(sheet)?;
        self.check_new_chart_id(&chart.id)?;
        chart.spec.normalize(self)?;
        check_place(self, index, chart.anchor, chart.width, chart.height)?;
        self.sheets[index].objects.charts.push(chart);
        Ok(())
    }

    pub(super) fn update_chart(&mut self, id: &str, mut spec: ChartSpec) -> Result<(), Error> {
        let found = self.find_chart(id)?;
        spec.normalize(self)?;
        self.sheets[found.sheet].objects.charts[found.chart].spec = spec;
        Ok(())
    }

    pub(super) fn move_chart(
        &mut self,
        id: &str,
        anchor: ChartAnchor,
        width: u32,
        height: u32,
    ) -> Result<(), Error> {
        let found = self.find_chart(id)?;
        check_place(self, found.sheet, anchor, width, height)?;
        let chart = &mut self.sheets[found.sheet].objects.charts[found.chart];
        chart.anchor = anchor;
        chart.width = width;
        chart.height = height;
        Ok(())
    }

    pub(super) fn remove_chart(&mut self, id: &str) -> Result<(), Error> {
        let found = self.find_chart(id)?;
        self.sheets[found.sheet].objects.charts.remove(found.chart);
        Ok(())
    }

    /// The charts on a sheet, bottom to top (the order they were added).
    ///
    /// # Errors
    ///
    /// [`Error::UnknownSheet`] when no sheet has the ID.
    pub fn charts(&self, sheet: &str) -> Result<Vec<Chart>, Error> {
        Ok(self.sheet(sheet)?.objects.charts.clone())
    }

    /// A chart's data, read from the cells' current values: its labels and each series'
    /// values, lined up, so that the app only draws them.
    ///
    /// # Errors
    ///
    /// [`Error::UnknownSheet`] when no sheet has the ID, [`Error::UnknownObject`] when no chart
    /// on it has `id`.
    pub fn chart_data(&self, sheet: &str, id: &str) -> Result<ChartData, Error> {
        let index = self.sheet_index(sheet)?;
        let chart = self.sheets[index]
            .objects
            .charts
            .iter()
            .find(|c| c.id == id)
            .ok_or_else(|| Error::UnknownObject {
                kind: "chart",
                id: id.to_owned(),
            })?;
        let spec = &chart.spec;
        let read = |data: &DataRange| -> (Option<Value>, Vec<Value>) {
            let mut values = self.range_values(data, spec.include_hidden);
            let header = (spec.header && !values.is_empty()).then(|| values.remove(0));
            (header, values)
        };
        let labels = spec.labels.as_ref().map(|data| read(data).1);
        let series: Vec<_> = spec.series.iter().map(|s| (s, read(&s.range))).collect();
        let points = labels
            .iter()
            .map(Vec::len)
            .chain(series.iter().map(|(_, (_, values))| values.len()))
            .max()
            .unwrap_or(0);
        let number = |v: Option<&Value>| match v {
            Some(Value::Number(n)) => Some(*n),
            _ => None,
        };
        Ok(ChartData {
            labels: (0..points)
                .map(|i| match &labels {
                    Some(labels) => labels.get(i).map(value_text).unwrap_or_default(),
                    None => (i + 1).to_string(),
                })
                .collect(),
            x: (0..points)
                .map(|i| match &labels {
                    Some(labels) => number(labels.get(i)),
                    None => Some(f64::from((i + 1) as u32)),
                })
                .collect(),
            series: series
                .iter()
                .enumerate()
                .map(|(i, (s, (header, values)))| SeriesData {
                    name: header.as_ref().map(value_text),
                    values: (0..points).map(|p| number(values.get(p))).collect(),
                    color: s.color.clone(),
                    kind: (spec.kind == ChartKind::Combo).then(|| {
                        s.kind.unwrap_or(if i == 0 {
                            SeriesKind::Column
                        } else {
                            SeriesKind::Line
                        })
                    }),
                    right_axis: s.right_axis,
                })
                .collect(),
        })
    }

    /// The values of a one-row or one-column range, in order, without the hidden rows (or
    /// columns) unless `include_hidden`. Empty when its sheet is gone.
    fn range_values(&self, data: &DataRange, include_hidden: bool) -> Vec<Value> {
        let Ok(sheet) = self.sheet_index(&data.sheet) else {
            return Vec::new();
        };
        let layout = &self.sheets[sheet];
        // Cells past the sheet's end are empty: they are not read one by one.
        let Some(r) = data.range.intersection(layout.bounds()) else {
            return Vec::new();
        };
        let filtered = if include_hidden {
            Vec::new()
        } else {
            self.filtered_rows(&data.sheet).unwrap_or_default()
        };
        let vertical = r.start_col == r.end_col && r.start_row != r.end_row;
        let cells: Vec<CellRef> = if vertical {
            (r.start_row..=r.end_row)
                .filter(|&row| {
                    include_hidden
                        || !(layout.rows.is_hidden(row) || filtered.binary_search(&row).is_ok())
                })
                .map(|row| CellRef {
                    row,
                    col: r.start_col,
                })
                .collect()
        } else {
            (r.start_col..=r.end_col)
                .filter(|&col| include_hidden || !layout.columns.is_hidden(col))
                .map(|col| CellRef {
                    row: r.start_row,
                    col,
                })
                .collect()
        };
        cells
            .into_iter()
            .map(|at| self.value_at(sheet, at))
            .collect()
    }
}
