//! Persisted worksheet print preferences and device-independent page planning.

use serde::{Deserialize, Serialize};

use crate::objects::moves::moved_pieces;
use crate::sheet::Sheet;
use crate::structure::Move;
use crate::{DrawingPlacement, Error, Op, Range, Workbook};

const DPI: f64 = 96.0;
const MAX_PAGES: usize = 10_000;
// Excel's per-axis manual break limit.
const MAX_BREAKS: usize = 1026;
const TOO_MANY_PAGES: Error = Error::Bounds("a print plan can include up to 10,000 pages");
const TOO_MANY_AREAS: Error = Error::Bounds("a worksheet can have up to 10,000 print areas");
// A page contains its own lists, so large fitted ranges with many manual breaks
// can produce an oversized result even when the number of pages is small.
const MAX_PAGE_LINES: usize = 8_000_000;

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub enum PaperSize {
    #[default]
    Letter,
    Legal,
    Statement,
    Executive,
    A3,
    A4,
    A5,
    B4,
    B5,
    Tabloid,
}

impl PaperSize {
    fn inches(self) -> (f64, f64) {
        match self {
            Self::Letter => (8.5, 11.0),
            Self::Legal => (8.5, 14.0),
            Self::Statement => (5.5, 8.5),
            Self::Executive => (7.25, 10.5),
            Self::A3 => (297.0 / 25.4, 420.0 / 25.4),
            Self::A4 => (210.0 / 25.4, 297.0 / 25.4),
            Self::A5 => (148.0 / 25.4, 210.0 / 25.4),
            Self::B4 => (250.0 / 25.4, 353.0 / 25.4),
            Self::B5 => (176.0 / 25.4, 250.0 / 25.4),
            Self::Tabloid => (11.0, 17.0),
        }
    }
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub enum PageOrientation {
    #[default]
    Portrait,
    Landscape,
}

/// Excel's margins: its three presets, or custom ones in inches.
#[derive(Debug, Default, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum PageMargins {
    #[default]
    Normal,
    Wide,
    Narrow,
    Custom {
        top: f64,
        bottom: f64,
        left: f64,
        right: f64,
    },
}

impl PageMargins {
    /// Top, bottom, left and right, in inches.
    fn inches(self) -> [f64; 4] {
        match self {
            Self::Normal => [0.75, 0.75, 0.7, 0.7],
            Self::Wide => [1.0; 4],
            Self::Narrow => [0.75, 0.75, 0.25, 0.25],
            Self::Custom {
                top,
                bottom,
                left,
                right,
            } => [top, bottom, left, right],
        }
    }
}

/// Excel's scaling. A fitted scale is never below Excel's 10 percent.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum PageScale {
    #[default]
    Actual,
    FitPage,
    FitColumns,
    FitRows,
    Custom {
        percent: u32,
    },
    /// Fit to so many pages wide by so many tall; 0 leaves that direction automatic.
    FitTo {
        width: u32,
        height: u32,
    },
}

/// Whether pages use the workbook's colors.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub enum PrintColor {
    #[default]
    Color,
    BlackAndWhite,
}

/// Content alignment within the sheet's print margins.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(deny_unknown_fields)]
pub struct PageCentering {
    pub horizontal: bool,
    pub vertical: bool,
}

/// Print settings for one worksheet.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PageSetup {
    pub paper: PaperSize,
    pub orientation: PageOrientation,
    pub margins: PageMargins,
    pub scale: PageScale,
    pub gridlines: bool,
    pub headings: bool,
    pub color: PrintColor,
    pub centering: PageCentering,
    pub repeat_frozen_rows: bool,
}

impl PageSetup {
    /// Whether the setup has what only version 10 of the file holds.
    pub(crate) fn is_v10(&self) -> bool {
        matches!(self.margins, PageMargins::Custom { .. })
            || matches!(self.scale, PageScale::FitTo { .. })
    }
}

impl Default for PageSetup {
    fn default() -> Self {
        Self {
            paper: PaperSize::Letter,
            orientation: PageOrientation::Portrait,
            margins: PageMargins::Normal,
            scale: PageScale::Actual,
            gridlines: true,
            headings: false,
            color: PrintColor::Color,
            centering: PageCentering::default(),
            repeat_frozen_rows: true,
        }
    }
}

/// Sheet direction, print rectangles and page breaks. A break is before the given line.
#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PageLayout {
    pub setup: PageSetup,
    pub right_to_left: bool,
    pub print_areas: Vec<Range>,
    pub row_breaks: Vec<u32>,
    pub column_breaks: Vec<u32>,
}

impl PageLayout {
    pub(crate) fn clip(&mut self, bounds: Range) {
        self.print_areas = self
            .print_areas
            .iter()
            .filter_map(|area| area.intersection(bounds))
            .collect();
        coalesce_areas(&mut self.print_areas);
        self.row_breaks
            .retain(|row| (1..=bounds.end_row).contains(row));
        self.column_breaks
            .retain(|col| (1..=bounds.end_col).contains(col));
    }

    pub(crate) fn moved_areas(&self, change: Move) -> Result<Vec<Range>, Error> {
        if self.print_areas.is_empty() {
            return Ok(Vec::new());
        }
        union(
            self.print_areas
                .iter()
                .flat_map(|&area| moved_pieces(change, area)),
        )
    }

    pub(crate) fn restructure(&mut self, change: Move, bounds: Range, areas: Vec<Range>) {
        self.print_areas = areas;
        if change.band.is_none() {
            let breaks = if change.columns {
                &mut self.column_breaks
            } else {
                &mut self.row_breaks
            };
            *breaks = breaks
                .iter()
                .filter_map(|&at| change.shift.index(at))
                .collect();
        }
        self.clip(bounds);
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub enum PrintScope {
    #[default]
    Sheet,
    Workbook,
    Selection,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PrintPlanRequest {
    pub sheet: String,
    pub scope: PrintScope,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub selection: Option<Range>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ignore_print_area: Option<bool>,
    /// A print preview can override setup without editing the workbook.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub setup: Option<PageSetup>,
}

/// One page, in CSS pixels at 96 pixels per inch. Rows and columns are worksheet indices.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PrintPage {
    pub sheet: String,
    pub setup: PageSetup,
    pub right_to_left: bool,
    pub rows: Vec<u32>,
    pub columns: Vec<u32>,
    pub scale: f64,
    pub paper_width: f64,
    pub paper_height: f64,
    pub content_width: f64,
    pub content_height: f64,
    pub offset_x: f64,
    pub offset_y: f64,
}

impl Workbook {
    /// The worksheet's saved print settings.
    ///
    /// # Errors
    /// Returns an error if there is no such sheet.
    pub fn page_layout(&self, sheet: &str) -> Result<&PageLayout, Error> {
        Ok(&self.sheet(sheet)?.page_layout)
    }

    /// Compiles a request into a sequence of printable pages.
    ///
    /// # Errors
    /// Returns an error for an unknown sheet, invalid selection, or an oversized plan.
    pub fn print_plan(&self, request: &PrintPlanRequest) -> Result<Vec<PrintPage>, Error> {
        let active = self.sheet_index(&request.sheet)?;
        if let Some(setup) = request.setup {
            check_setup(setup)?;
        }
        let selection = match (request.scope, request.selection) {
            (PrintScope::Selection, Some(area)) => {
                area.check()?;
                Some(
                    area.intersection(self.sheets[active].bounds())
                        .ok_or(Error::Bounds("print selection is outside the sheet"))?,
                )
            }
            (PrintScope::Selection, None) => {
                return Err(Error::Bounds("print selection needs a range"));
            }
            _ => None,
        };
        let mut pages = Vec::new();
        let mut page_lines = 0;
        for (index, sheet) in self.sheets.iter().enumerate() {
            let included = match request.scope {
                PrintScope::Workbook => !sheet.hidden,
                _ => index == active,
            };
            if !included {
                continue;
            }
            let areas = if let Some(area) = selection {
                vec![area]
            } else if request.ignore_print_area != Some(true)
                && !sheet.page_layout.print_areas.is_empty()
            {
                sheet.page_layout.print_areas.clone()
            } else {
                used_range(sheet, self.formulas.spill_end(index))
                    .into_iter()
                    .collect()
            };
            let filtered = self.filtered_rows(&sheet.id)?;
            let setup = request.setup.unwrap_or(sheet.page_layout.setup);
            for area in areas {
                if let Some(plan) = AreaPlan::new(sheet, area, &filtered, setup)? {
                    plan.append(sheet, &mut pages, &mut page_lines)?;
                }
            }
        }
        Ok(pages)
    }

    pub(crate) fn apply_page_layout(&mut self, op: Op) -> Result<(), Error> {
        match op {
            Op::SetPageSetup { sheet, setup } => {
                check_setup(setup)?;
                self.sheet_mut(&sheet)?.page_layout.setup = setup;
            }
            Op::SetSheetRightToLeft { sheet, enabled } => {
                self.sheet_mut(&sheet)?.page_layout.right_to_left = enabled;
            }
            Op::SetPrintAreas { sheet, areas } => self.set_print_areas(&sheet, areas, false)?,
            Op::AddPrintArea { sheet, area } => self.set_print_areas(&sheet, vec![area], true)?,
            Op::SetPageBreak {
                sheet,
                row,
                column,
                enabled,
            } => {
                let sheet = self.sheet_mut(&sheet)?;
                if row.is_none() && column.is_none() {
                    return Err(Error::Bounds("a page break needs a row or a column"));
                }
                if row.is_some_and(|at| !(1..sheet.rows.count).contains(&at))
                    || column.is_some_and(|at| !(1..sheet.columns.count).contains(&at))
                {
                    return Err(Error::Bounds(
                        "a break must be before an existing line after the first",
                    ));
                }
                let adds_break = |lines: &[u32], at: Option<u32>| {
                    enabled
                        && lines.len() == MAX_BREAKS
                        && at.is_some_and(|line| lines.binary_search(&line).is_err())
                };
                if adds_break(&sheet.page_layout.row_breaks, row)
                    || adds_break(&sheet.page_layout.column_breaks, column)
                {
                    return Err(Error::Bounds(
                        "a worksheet can have up to 1,026 breaks on each axis",
                    ));
                }
                update_break(&mut sheet.page_layout.row_breaks, row, enabled);
                update_break(&mut sheet.page_layout.column_breaks, column, enabled);
            }
            Op::ResetPageBreaks { sheet } => {
                let layout = &mut self.sheet_mut(&sheet)?.page_layout;
                layout.row_breaks.clear();
                layout.column_breaks.clear();
            }
            op => return self.apply_formula_options(op),
        }
        Ok(())
    }

    fn set_print_areas(&mut self, sheet: &str, areas: Vec<Range>, add: bool) -> Result<(), Error> {
        let sheet = self.sheet_mut(sheet)?;
        for &area in &areas {
            area.check()?;
            if !sheet.bounds().contains(area) {
                return Err(Error::Bounds("print area is outside the sheet"));
            }
        }
        let prior = if add {
            sheet.page_layout.print_areas.as_slice()
        } else {
            &[]
        };
        if prior.len() + areas.len() > MAX_PAGES {
            return Err(TOO_MANY_AREAS);
        }
        sheet.page_layout.print_areas = union(prior.iter().copied().chain(areas))?;
        Ok(())
    }
}

fn check_setup(setup: PageSetup) -> Result<(), Error> {
    match setup.scale {
        PageScale::Custom { percent } if !(10..=400).contains(&percent) => {
            return Err(Error::Bounds(
                "custom print scaling must be 10 to 400 percent",
            ));
        }
        // Excel's limits: up to 32,767 pages each way, at least one way given.
        PageScale::FitTo { width, height }
            if (width == 0 && height == 0) || width > 32_767 || height > 32_767 =>
        {
            return Err(Error::Bounds(
                "fit to pages needs up to 32,767 pages wide or tall",
            ));
        }
        _ => {}
    }
    let [top, bottom, left, right] = setup.margins.inches();
    let (width, height) = setup.paper.inches();
    let (width, height) = match setup.orientation {
        PageOrientation::Portrait => (width, height),
        PageOrientation::Landscape => (height, width),
    };
    // Excel refuses margins that leave no room on the page.
    if [top, bottom, left, right]
        .iter()
        .any(|m| !m.is_finite() || *m < 0.0)
        || left + right >= width
        || top + bottom >= height
    {
        return Err(Error::Bounds(
            "margins must be positive and leave room on the page",
        ));
    }
    Ok(())
}

fn update_break(breaks: &mut Vec<u32>, at: Option<u32>, enabled: bool) {
    if let Some(at) = at {
        match breaks.binary_search(&at) {
            Ok(index) if !enabled => {
                breaks.remove(index);
            }
            Err(index) if enabled => breaks.insert(index, at),
            _ => {}
        }
    }
}

fn union(areas: impl IntoIterator<Item = Range>) -> Result<Vec<Range>, Error> {
    let mut result: Vec<Range> = Vec::new();
    let mut remaining = Vec::new();
    for area in areas {
        remaining.clear();
        remaining.push(area);
        for &existing in &result {
            let mut next = Vec::new();
            for piece in remaining.drain(..) {
                if let Some(intersection) = piece.intersection(existing) {
                    next.extend(piece.around(intersection));
                } else {
                    next.push(piece);
                }
            }
            remaining = next;
            if remaining.len() > MAX_PAGES {
                return Err(TOO_MANY_AREAS);
            }
            if remaining.is_empty() {
                break;
            }
        }
        if result.len() + remaining.len() > MAX_PAGES {
            return Err(TOO_MANY_AREAS);
        }
        result.append(&mut remaining);
    }
    coalesce_areas(&mut result);
    Ok(result)
}

// Coalesce aligned adjacent rectangles, including those formed by subtracting
// overlap, so adding part of the same print area does not create an extra page.
fn coalesce_areas(areas: &mut Vec<Range>) {
    loop {
        let len = areas.len();
        coalesce(areas, false);
        coalesce(areas, true);
        if areas.len() == len {
            break;
        }
    }
    areas.sort_unstable();
}

fn coalesce(areas: &mut Vec<Range>, transpose: bool) {
    let orient = |area: Range| if transpose { area.transpose() } else { area };
    areas.sort_unstable_by_key(|&area| {
        let area = orient(area);
        (area.start_col, area.end_col, area.start_row)
    });
    let mut output: Vec<Range> = Vec::new();
    for area in areas.drain(..).map(orient) {
        if let Some(previous) = output.last_mut()
            && previous.start_col == area.start_col
            && previous.end_col == area.end_col
            && previous.end_row + 1 == area.start_row
        {
            previous.end_row = area.end_row;
        } else {
            output.push(area);
        }
    }
    areas.extend(output.into_iter().map(orient));
}

fn used_range(sheet: &Sheet, spill_end: Option<(u32, u32)>) -> Option<Range> {
    let mut end = spill_end;
    let mut include = |row, col| {
        let (r, c) = end.unwrap_or_default();
        end = Some((r.max(row), c.max(col)));
    };
    for cell in sheet.cells.keys() {
        include(cell.row, cell.col);
    }
    for r in &sheet.formats.0 {
        if r.value.fill_color.is_some() {
            include(r.range.end_row, r.range.end_col);
        }
    }
    for r in &sheet.horizontal.0 {
        include(r.range.end_row.saturating_sub(1), r.range.end_col);
    }
    for r in &sheet.vertical.0 {
        include(r.range.end_row, r.range.end_col.saturating_sub(1));
    }
    for m in &sheet.merges {
        include(m.end_row, m.end_col);
    }
    for drawing in &sheet.objects.insert.drawings {
        match drawing.placement {
            DrawingPlacement::InCell { cell } => include(cell.row, cell.col),
            DrawingPlacement::OverCells { anchor, .. } => include(anchor.row, anchor.col),
        }
    }
    for chart in &sheet.objects.charts {
        include(chart.anchor.row, chart.anchor.col);
    }
    let (row, col) = end?;
    Range::from_size(row + 1, col + 1).intersection(sheet.bounds())
}

#[derive(Default)]
struct PageLines {
    indices: Vec<u32>,
    size: f64,
}

#[derive(Clone, Copy)]
struct Line {
    at: u32,
    px: f64,
}

fn cut(
    lines: &[Line],
    repeat: &[Line],
    breaks: &[u32],
    room: f64,
) -> Result<Vec<PageLines>, Error> {
    let mut pages = Vec::new();
    let mut page = PageLines::default();
    let mut prior = None;
    let mut breaks = breaks.iter().peekable();
    for &Line { at, px } in lines {
        let mut manual_break = false;
        while breaks.peek().is_some_and(|&&line| line <= at) {
            manual_break |= prior.is_some();
            breaks.next();
        }
        if prior.is_some() && (manual_break || page.size + px > room + 1e-7) {
            pages.push(std::mem::take(&mut page));
            if pages.len() == MAX_PAGES {
                return Err(TOO_MANY_PAGES);
            }
            for line in repeat.iter().filter(|line| line.at < at) {
                page.indices.push(line.at);
                page.size += line.px;
            }
        }
        page.indices.push(at);
        page.size += px;
        prior = Some(at);
    }
    if !page.indices.is_empty() {
        pages.push(page);
    }
    Ok(pages)
}

struct AreaPlan {
    setup: PageSetup,
    rows: Vec<PageLines>,
    columns: Vec<PageLines>,
    scale: f64,
    paper: (f64, f64),
    margin: (f64, f64),
    room: (f64, f64),
    headings: (f64, f64),
}

impl AreaPlan {
    fn new(
        sheet: &Sheet,
        area: Range,
        filtered: &[u32],
        setup: PageSetup,
    ) -> Result<Option<Self>, Error> {
        let layout = &sheet.page_layout;
        let (width, height) = setup.paper.inches();
        let paper = match setup.orientation {
            PageOrientation::Portrait => (width * DPI, height * DPI),
            PageOrientation::Landscape => (height * DPI, width * DPI),
        };
        let [top, bottom, left, right] = setup.margins.inches().map(|m| m * DPI);
        // The left and top margins, where content starts.
        let margin = (left, top);
        let room = (paper.0 - left - right, paper.1 - top - bottom);
        let headings = if setup.headings {
            (36.0, 21.0)
        } else {
            (0.0, 0.0)
        };
        let rows: Vec<_> = (area.start_row..=area.end_row)
            .filter(|&at| filtered.binary_search(&at).is_err())
            .filter_map(|at| sheet.rows.visible_pixels(at, 21).map(|px| Line { at, px }))
            .collect();
        let columns: Vec<_> = (area.start_col..=area.end_col)
            .filter_map(|at| {
                sheet
                    .columns
                    .visible_pixels(at, 100)
                    .map(|px| Line { at, px })
            })
            .collect();
        if rows.is_empty() || columns.is_empty() {
            return Ok(None);
        }
        let fit_width = room.0 / (columns.iter().map(|line| line.px).sum::<f64>() + headings.0);
        let fit_height = room.1 / (rows.iter().map(|line| line.px).sum::<f64>() + headings.1);
        let pages = |count: u32, fit: f64| {
            if count == 0 {
                f64::INFINITY
            } else {
                fit * f64::from(count)
            }
        };
        // Excel scales fitted pages down to 10 percent at the least.
        let scale = match setup.scale {
            PageScale::Actual => 1.0,
            PageScale::FitPage => 1.0_f64.min(fit_width).min(fit_height).max(0.1),
            PageScale::FitColumns => 1.0_f64.min(fit_width).max(0.1),
            PageScale::FitRows => 1.0_f64.min(fit_height).max(0.1),
            PageScale::FitTo { width, height } => 1.0_f64
                .min(pages(width, fit_width))
                .min(pages(height, fit_height))
                .max(0.1),
            PageScale::Custom { percent } => f64::from(percent) / 100.0,
        };
        let fits_rows = matches!(
            setup.scale,
            PageScale::FitPage | PageScale::FitRows | PageScale::FitTo { height: 1.., .. }
        );
        let fits_columns = matches!(
            setup.scale,
            PageScale::FitPage | PageScale::FitColumns | PageScale::FitTo { width: 1.., .. }
        );
        let repeat = if setup.repeat_frozen_rows {
            &rows[..rows.partition_point(|line| line.at < sheet.rows.frozen)]
        } else {
            &[]
        };
        let row_room = room.1 / scale - headings.1;
        let repeat = if repeat.iter().map(|line| line.px).sum::<f64>() < row_room / 2.0 {
            repeat
        } else {
            &[]
        };
        let row_breaks = if fits_rows {
            &[][..]
        } else {
            &layout.row_breaks
        };
        let col_breaks = if fits_columns {
            &[][..]
        } else {
            &layout.column_breaks
        };
        let rows = cut(&rows, repeat, row_breaks, row_room)?;
        let columns = cut(&columns, &[], col_breaks, room.0 / scale - headings.0)?;
        Ok(Some(Self {
            setup,
            rows,
            columns,
            scale,
            paper,
            margin,
            room,
            headings,
        }))
    }

    fn append(
        self,
        sheet: &Sheet,
        pages: &mut Vec<PrintPage>,
        lines: &mut usize,
    ) -> Result<(), Error> {
        if pages.len() + self.rows.len() * self.columns.len() > MAX_PAGES {
            return Err(TOO_MANY_PAGES);
        }
        let layout = &sheet.page_layout;
        let setup = self.setup;
        for cols in &self.columns {
            for rows in &self.rows {
                *lines += cols.indices.len() + rows.indices.len();
                if *lines > MAX_PAGE_LINES {
                    return Err(Error::Bounds(
                        "the print plan contains too many repeated rows or columns",
                    ));
                }
                let width = (cols.size + self.headings.0) * self.scale;
                let height = (rows.size + self.headings.1) * self.scale;
                let x = (self.room.0 - width).max(0.0);
                let y = (self.room.1 - height).max(0.0);
                pages.push(PrintPage {
                    sheet: sheet.id.clone(),
                    setup,
                    right_to_left: layout.right_to_left,
                    rows: rows.indices.clone(),
                    columns: cols.indices.clone(),
                    scale: self.scale,
                    paper_width: self.paper.0,
                    paper_height: self.paper.1,
                    content_width: width,
                    content_height: height,
                    offset_x: self.margin.0
                        + if setup.centering.horizontal {
                            x / 2.0
                        } else if layout.right_to_left {
                            x
                        } else {
                            0.0
                        },
                    offset_y: self.margin.1
                        + if setup.centering.vertical {
                            y / 2.0
                        } else {
                            0.0
                        },
                });
            }
        }
        Ok(())
    }
}
