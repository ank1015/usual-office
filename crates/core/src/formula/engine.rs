//! Reverse dependencies and the value cache. These are rebuilt from inputs when sheet
//! names/indices change; ordinary edits only invalidate formulas reachable from the edit.
//!
//! Three things go beyond a formula's written references:
//!
//! - **Computed references** (`INDIRECT`, `OFFSET`): what such a formula read is recorded when
//!   it is evaluated, and counts as a dependency until it is evaluated again.
//! - **Volatile functions** (`TODAY`, `NOW`, `RAND`, `RANDBETWEEN`): their formulas are worked
//!   out again on every edit and every clock change, as Sheets recalculates them on every change.
//! - **Spilled arrays**: a formula whose answer is an array shows it in the cells below and to the
//!   right of it, when those are empty; otherwise it gives `#REF!`. A change to what an array
//!   covers makes the formulas that read those cells be worked out again, in another pass.

use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::rc::Rc;

use serde::{Deserialize, Serialize};

use crate::sheet::Sheet;
use crate::{CellRef, Error, FormulaError, MAX_COLS, MAX_INPUT_LEN, MAX_ROWS, NumberFormat, Value};

use super::eval::{Answer, Array, Evaluation, Step};
use super::names::{Names, compile};
use super::parse::{Kind, tokenize};
use super::structured::{Rename, TableRef, rewrite_token};
use super::{Area, CalculationMode, Expr, Formula, Place, name_char};
use crate::objects::column_names;

/// The time volatile functions see, given by the app: the engine has no clock of its own.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub struct Clock {
    /// Milliseconds since 1970-01-01 UTC, as JavaScript's `Date.now()`.
    pub unix_ms: f64,
    /// The local time's offset from UTC, in minutes (`-new Date().getTimezoneOffset()`).
    pub utc_offset_minutes: f64,
}

impl Clock {
    /// The time as a serial number (days since 1899-12-30), local time.
    fn serial(self) -> f64 {
        self.unix_ms / 86_400_000.0 + self.utc_offset_minutes / 1440.0 + 25_569.0
    }

    /// The local day.
    fn day(self) -> f64 {
        self.serial().floor()
    }
}

/// A spill feeding back into itself could otherwise move forever.
const MAX_PASSES: usize = 16;

#[derive(Debug, Clone, PartialEq)]
struct Computed {
    formula: Formula,
    /// What the cell shows: an array's first value, or `#REF!` when it cannot spill.
    value: Value,
    /// The formula's array answer, spilled or not.
    array: Option<Rc<Array>>,
    spilled: bool,
    /// The references indexed for it: those written, and those it computed when last evaluated.
    deps: Vec<Area>,
    /// Where it links to, made by `HYPERLINK`.
    link: Option<String>,
}

impl Computed {
    fn footprint(&self, anchor: Place) -> Option<Area> {
        self.array.as_ref().map(|array| footprint(anchor, array))
    }
}

/// The cells an array answer at `anchor` covers, clipped to the sheet.
fn footprint(anchor: Place, array: &Array) -> Area {
    let rows = u32::try_from(array.rows).unwrap_or(u32::MAX);
    let cols = u32::try_from(array.cols).unwrap_or(u32::MAX);
    Area {
        sheet: anchor.sheet,
        first: anchor.at,
        last: CellRef {
            row: anchor.at.row.saturating_add(rows - 1).min(MAX_ROWS - 1),
            col: anchor.at.col.saturating_add(cols - 1).min(MAX_COLS - 1),
        },
    }
}

#[derive(Debug, Default, Clone)]
pub(crate) struct Formulas {
    cells: BTreeMap<Place, Computed>,
    pub(crate) names: Names,
    pub(crate) mode: CalculationMode,
    points: BTreeMap<Place, BTreeSet<Place>>,
    ranges: BTreeMap<usize, BTreeSet<(Area, Place)>>,
    volatile: BTreeSet<Place>,
    /// Formulas whose answer is an array, spilled or not.
    anchors: BTreeSet<Place>,
    clock: Option<Clock>,
    /// The local day volatile formulas were last worked out on.
    volatile_day: Option<f64>,
    /// Counts recalculations of volatile formulas, so that `RAND` changes each time.
    generation: u64,
}

/// Two workbooks are the same whatever the clock they were last given and however many times
/// their volatile formulas were worked out: those are the app's, not the workbook's.
impl PartialEq for Formulas {
    fn eq(&self, other: &Self) -> bool {
        self.cells == other.cells
            && self.names == other.names
            && self.mode == other.mode
            && self.points == other.points
            && self.ranges == other.ranges
            && self.volatile == other.volatile
            && self.anchors == other.anchors
    }
}

/// The cells of a range that are not empty, row by row.
pub(super) type Cells = Rc<[(CellRef, Value)]>;

/// What a pass of recalculation has read, kept for the rest of the pass: a cell worked out in
/// a pass does not change again in it, so neither does a range whose cells all are.
#[derive(Default)]
pub(super) struct Reads {
    cells: RefCell<HashMap<Area, Cells>>,
    /// Ranges of more than one cell whose cells are all worked out, none of them in a loop.
    ready: RefCell<HashSet<Area>>,
    /// Each sheet's last row and column with an input, once read: inputs do not change in a pass.
    inputs_end: RefCell<HashMap<usize, CellRef>>,
}

/// The cells, as formulas read them during a recalculation.
pub(super) struct Book<'a> {
    sheets: &'a [Sheet],
    cells: &'a BTreeMap<Place, Computed>,
    anchors: &'a BTreeSet<Place>,
    pending: &'a BTreeSet<Place>,
    open: &'a BTreeMap<Place, usize>,
    reads: &'a Reads,
    /// The date and time as a serial number (days since 1899-12-30), local time.
    pub(super) now: f64,
}

impl Book<'_> {
    fn busy(&self, place: Place) -> bool {
        self.pending.contains(&place) || self.open.contains_key(&place)
    }

    /// A cell's value, once worked out. One still waiting for its formula is in a loop with the
    /// formula reading it: `#REF!`.
    pub(super) fn value(&self, place: Place) -> Value {
        let reference = Value::Error(FormulaError::Reference);
        if let Some(computed) = self.cells.get(&place) {
            return if self.busy(place) {
                reference
            } else {
                computed.value.clone()
            };
        }
        if let Some(input) = self.sheets[place.sheet].cells.get(&place.at) {
            return Value::parse(input).unwrap_or(Value::Empty);
        }
        match spill_at(self.cells, self.anchors, place) {
            Some((anchor, _)) if self.busy(anchor) => reference,
            Some((_, value)) => value,
            None => Value::Empty,
        }
    }

    /// The first formula cell an area depends on that is not worked out yet, skipping those in
    /// a loop, with where to resume looking.
    pub(super) fn pending(
        &self,
        area: Area,
        from: Option<Place>,
        skip: &[Place],
    ) -> Option<(Option<Place>, Place)> {
        if self.ready(area) {
            return None;
        }
        let start = from.unwrap_or(Place {
            sheet: area.sheet,
            at: area.first,
        });
        let end = Place {
            sheet: area.sheet,
            at: area.last,
        };
        if start <= end {
            for (&place, _) in self.cells.range(start..=end) {
                if area.contains(place.at) && self.busy(place) && !skip.contains(&place) {
                    return Some((Some(place), place));
                }
            }
        }
        let done = Some(Place {
            sheet: area.sheet,
            at: CellRef {
                row: area.last.row,
                col: u32::MAX,
            },
        });
        let waiting = self
            .anchors
            .iter()
            .find(|&&anchor| {
                self.busy(anchor)
                    && !skip.contains(&anchor)
                    && self.cells[&anchor]
                        .footprint(anchor)
                        .is_some_and(|f| f.intersects(area))
            })
            .map(|&anchor| (done, anchor));
        // One cell is as quick to check again as to look up.
        if waiting.is_none() && skip.is_empty() && area.single().is_none() {
            self.reads.ready.borrow_mut().insert(area);
        }
        waiting
    }

    /// The cells of an area that are not empty, row by row, spilled values included. Read once
    /// a range's cells are worked out, they are kept for the rest of the pass.
    pub(super) fn cells_in(&self, area: Area) -> Cells {
        if let Some(cells) = self.reads.cells.borrow().get(&area) {
            return cells.clone();
        }
        let cells: Cells = self.read_cells(area).into();
        if self.ready(area) {
            self.reads.cells.borrow_mut().insert(area, cells.clone());
        }
        cells
    }

    /// Whether an area is inside one whose cells are all worked out in this pass.
    fn ready(&self, area: Area) -> bool {
        self.reads.ready.borrow().iter().any(|ready| {
            ready.sheet == area.sheet && ready.contains(area.first) && ready.contains(area.last)
        })
    }

    fn read_cells(&self, area: Area) -> Vec<(CellRef, Value)> {
        let sheet = &self.sheets[area.sheet];
        let mut cells: Vec<(CellRef, Value)> = sheet
            .cells
            .range(area.first..=area.last)
            .filter(|(at, _)| area.contains(**at))
            .map(|(&at, _)| {
                let value = self.value(Place {
                    sheet: area.sheet,
                    at,
                });
                (at, value)
            })
            .filter(|(_, value)| !matches!(value, Value::Empty))
            .collect();
        let mut spilled = false;
        for &anchor in self.anchors.iter().filter(|a| a.sheet == area.sheet) {
            let computed = &self.cells[&anchor];
            let (Some(array), true) = (&computed.array, computed.spilled) else {
                continue;
            };
            let region = footprint(anchor, array);
            if !region.intersects(area) {
                continue;
            }
            let busy = self.busy(anchor);
            for row in region.first.row.max(area.first.row)..=region.last.row.min(area.last.row) {
                for col in region.first.col.max(area.first.col)..=region.last.col.min(area.last.col)
                {
                    let at = CellRef { row, col };
                    if at == anchor.at {
                        continue;
                    }
                    let value = if busy {
                        Value::Error(FormulaError::Reference)
                    } else {
                        array
                            .get(
                                (row - anchor.at.row) as usize,
                                (col - anchor.at.col) as usize,
                            )
                            .clone()
                    };
                    if !matches!(value, Value::Empty) {
                        cells.push((at, value));
                        spilled = true;
                    }
                }
            }
        }
        if spilled {
            cells.sort_by_key(|(at, _)| *at);
        }
        cells
    }

    /// An area, without the part of a whole row or column past the sheet's contents: a sheet
    /// has a million rows, and `A:A` reads only as far as anything is in it.
    pub(super) fn limit(&self, area: Area) -> Area {
        let whole_rows = area.last.row == MAX_ROWS - 1;
        let whole_cols = area.last.col == MAX_COLS - 1;
        if !whole_rows && !whole_cols {
            return area;
        }
        let end = self.contents_end(area.sheet);
        let mut last = area.last;
        if whole_rows {
            last.row = end.row.max(area.first.row);
        }
        if whole_cols {
            last.col = end.col.max(area.first.col);
        }
        Area { last, ..area }
    }

    /// The last row and the last column of a sheet that hold an input or a spilled value.
    fn contents_end(&self, sheet: usize) -> CellRef {
        let inputs = *self
            .reads
            .inputs_end
            .borrow_mut()
            .entry(sheet)
            .or_insert_with(|| {
                let cells = &self.sheets[sheet].cells;
                CellRef {
                    row: cells.last_key_value().map_or(0, |(at, _)| at.row),
                    col: cells.keys().map(|at| at.col).max().unwrap_or(0),
                }
            });
        let from = Place {
            sheet,
            at: CellRef { row: 0, col: 0 },
        };
        self.anchors
            .range(from..)
            .take_while(|anchor| anchor.sheet == sheet)
            .filter(|&&anchor| !self.busy(anchor))
            .filter_map(|anchor| {
                let computed = &self.cells[anchor];
                computed
                    .spilled
                    .then(|| computed.footprint(*anchor))
                    .flatten()
            })
            .fold(inputs, |end, area| CellRef {
                row: end.row.max(area.last.row),
                col: end.col.max(area.last.col),
            })
    }

    /// The cells a table reference names for a formula at `place`, and all of its table.
    /// No table of the name is `#NAME?`.
    pub(super) fn table_area(
        &self,
        reference: &TableRef,
        place: Place,
    ) -> Result<(Area, Area), FormulaError> {
        let (sheet, table) = if reference.table.is_empty() {
            // `[@Column]`, written in a table: that table.
            let table = self.sheets[place.sheet]
                .objects
                .tables
                .iter()
                .find(|t| t.range.has(place.at))
                .ok_or(FormulaError::Reference)?;
            (place.sheet, table)
        } else {
            self.sheets
                .iter()
                .enumerate()
                .find_map(|(i, s)| {
                    s.objects
                        .tables
                        .iter()
                        .find(|t| t.name.eq_ignore_ascii_case(&reference.table))
                        .map(|t| (i, t))
                })
                .ok_or(FormulaError::Name)?
        };
        let names = column_names(table, |at| self.value(Place { sheet, at }));
        let area = reference.area(sheet, table, &names, place.at)?;
        let range = table.range;
        let whole = Area {
            sheet,
            first: CellRef {
                row: range.start_row,
                col: range.start_col,
            },
            last: CellRef {
                row: range.end_row,
                col: range.end_col,
            },
        };
        Ok((area, whole))
    }

    pub(super) fn sheet_named(&self, name: &str) -> Option<usize> {
        let name = name.to_lowercase();
        self.sheets
            .iter()
            .position(|s| s.name.to_lowercase() == name)
    }
}

/// The value spilled into a cell with no input, and the formula it comes from.
fn spill_at(
    cells: &BTreeMap<Place, Computed>,
    anchors: &BTreeSet<Place>,
    place: Place,
) -> Option<(Place, Value)> {
    let first = Place {
        sheet: place.sheet,
        at: CellRef { row: 0, col: 0 },
    };
    anchors.range(first..place).find_map(|&anchor| {
        let computed = &cells[&anchor];
        let array = computed.array.as_ref().filter(|_| computed.spilled)?;
        let region = footprint(anchor, array);
        region.contains(place.at).then(|| {
            let value = array.get(
                (place.at.row - anchor.at.row) as usize,
                (place.at.col - anchor.at.col) as usize,
            );
            (anchor, value.clone())
        })
    })
}

impl Formulas {
    /// The ranges a cell's formula names as written, on its own sheet (Auto Outline's).
    pub(crate) fn written_references(&self, place: Place) -> Vec<crate::Range> {
        self.cells.get(&place).map_or_else(Vec::new, |computed| {
            computed
                .formula
                .references()
                .filter(|area| area.sheet == place.sheet)
                .map(|area| crate::Range {
                    start_row: area.first.row,
                    start_col: area.first.col,
                    end_row: area.last.row,
                    end_col: area.last.col,
                })
                .collect()
        })
    }

    pub(crate) fn value(&self, place: Place, input: &str) -> Value {
        self.cells.get(&place).map_or_else(
            || Value::parse(input).unwrap_or(Value::Empty),
            |computed| computed.value.clone(),
        )
    }

    /// The number format a formula's answer takes when its cell has none (`=A1+1` of a date is a
    /// date).
    pub(crate) fn inherited_format(&self, sheets: &[Sheet], place: Place) -> Option<NumberFormat> {
        let computed = self.cells.get(&place)?;
        super::auto_format::inherited(&computed.formula, sheets)
    }

    /// The cells of a sheet whose formulas link somewhere (`HYPERLINK`), with the address.
    pub(crate) fn links(&self, sheet: usize) -> Vec<(CellRef, String)> {
        let first = Place {
            sheet,
            at: CellRef { row: 0, col: 0 },
        };
        let last = Place {
            sheet,
            at: CellRef {
                row: u32::MAX,
                col: u32::MAX,
            },
        };
        self.cells
            .range(first..=last)
            .filter_map(|(place, computed)| computed.link.clone().map(|url| (place.at, url)))
            .collect()
    }

    /// The value an array spills into a cell with no input.
    pub(crate) fn spilled(&self, place: Place) -> Option<Value> {
        spill_at(&self.cells, &self.anchors, place).map(|(_, value)| value)
    }

    /// The cells of a sheet that show a spilled value, not empty, in row and column order.
    pub(crate) fn spill_end(&self, sheet: usize) -> Option<(u32, u32)> {
        self.anchors
            .iter()
            .filter(|anchor| anchor.sheet == sheet)
            .filter_map(|&anchor| {
                let computed = &self.cells[&anchor];
                computed
                    .spilled
                    .then(|| computed.footprint(anchor))
                    .flatten()
            })
            .map(|area| (area.last.row, area.last.col))
            .reduce(|(row, col), (r, c)| (row.max(r), col.max(c)))
    }

    pub(crate) fn spilled_cells(&self, sheet: usize) -> Vec<(CellRef, Value)> {
        let mut cells = Vec::new();
        for &anchor in self.anchors.iter().filter(|a| a.sheet == sheet) {
            let computed = &self.cells[&anchor];
            let (Some(array), true) = (&computed.array, computed.spilled) else {
                continue;
            };
            let region = footprint(anchor, array);
            for row in region.first.row..=region.last.row {
                for col in region.first.col..=region.last.col {
                    let value = array.get(
                        (row - anchor.at.row) as usize,
                        (col - anchor.at.col) as usize,
                    );
                    let at = CellRef { row, col };
                    if at != anchor.at && !matches!(value, Value::Empty) {
                        cells.push((at, value.clone()));
                    }
                }
            }
        }
        cells.sort_by_key(|(at, _)| *at);
        cells
    }

    /// The time volatile functions see.
    pub(crate) fn clock(&self) -> Option<Clock> {
        self.clock
    }

    /// Sets the time volatile functions see when they are next worked out, without working
    /// them out now.
    pub(crate) fn keep_clock(&mut self, clock: Option<Clock>) {
        self.clock = clock;
    }

    /// Sets the time volatile functions see, and works them out again.
    pub(crate) fn set_clock(&mut self, sheets: &[Sheet], clock: Clock) {
        self.clock = Some(clock);
        if self.mode != CalculationMode::Manual && !self.volatile.is_empty() {
            self.generation += 1;
            let seeds: Vec<Place> = self.volatile.iter().copied().collect();
            let dirty = self.affected(&seeds, &[]);
            self.recalculate(sheets, dirty);
        }
    }

    /// Moves the clock on, as the app does while a workbook is open. Volatile formulas are worked
    /// out again only when the local date has changed since they last were, so that `TODAY()`
    /// follows the date, while `NOW()` and `RAND()` change on edits, as Sheets recalculates "on
    /// change". Cheap when the date is the same, or there are no volatile formulas. Says
    /// whether the date changed: what depends on today (filters too) may then show otherwise.
    pub(crate) fn tick(&mut self, sheets: &[Sheet], clock: Clock) -> bool {
        let new_day = self.clock.map(Clock::day) != Some(clock.day());
        if self.mode != CalculationMode::Manual
            && !self.volatile.is_empty()
            && self.volatile_day != Some(clock.day())
        {
            self.set_clock(sheets, clock);
            return true;
        }
        self.clock = Some(clock);
        new_day
    }

    pub(crate) fn edit(&mut self, sheets: &[Sheet], place: Place) {
        let mut areas = vec![Area {
            sheet: place.sheet,
            first: place.at,
            last: place.at,
        }];
        let old = self.cells.remove(&place);
        if let Some(old) = &old {
            self.unindex(place, &old.deps);
            self.volatile.remove(&place);
            self.anchors.remove(&place);
            if old.spilled
                && let Some(region) = old.footprint(place)
            {
                areas.push(region);
            }
        }
        if let Some(input) = sheets[place.sheet]
            .cells
            .get(&place.at)
            .filter(|s| s.starts_with('='))
        {
            self.insert(place, input, sheets);
            if self.mode == CalculationMode::Manual {
                // As in Excel, the formula just entered is worked out; what depends on it
                // waits for Calculate Now.
                self.pass(sheets, BTreeSet::from([place]));
            }
        }
        if self.mode == CalculationMode::Manual {
            if sheets[place.sheet].cells.contains_key(&place.at)
                && let Some((anchor, _)) = spill_at(&self.cells, &self.anchors, place)
                && let Some(computed) = self.cells.get_mut(&anchor)
            {
                // A cached spill cannot cover a cell the person just populated.
                computed.spilled = false;
            }
            return;
        }
        if !self.volatile.is_empty() {
            self.generation += 1;
        }
        let mut seeds: Vec<Place> = self.volatile.iter().copied().collect();
        seeds.push(place);
        let dirty = self.affected(&seeds, &areas);
        self.recalculate(sheets, dirty);
    }

    /// After many cells that hold no formula, before or after, got new inputs: what depends
    /// on them is worked out once.
    pub(crate) fn values_set(&mut self, sheets: &[Sheet], sheet: usize, ranges: &[crate::Range]) {
        if self.mode == CalculationMode::Manual || ranges.is_empty() {
            return;
        }
        let areas: Vec<Area> = ranges
            .iter()
            .map(|range| Area {
                sheet,
                first: CellRef {
                    row: range.start_row,
                    col: range.start_col,
                },
                last: CellRef {
                    row: range.end_row,
                    col: range.end_col,
                },
            })
            .collect();
        if !self.volatile.is_empty() {
            self.generation += 1;
        }
        let seeds: Vec<Place> = self.volatile.iter().copied().collect();
        let dirty = self.affected(&seeds, &areas);
        self.recalculate(sheets, dirty);
    }

    pub(crate) fn inputs_pruned(&mut self, sheets: &[Sheet]) {
        if self.mode != CalculationMode::Manual {
            self.sheets_changed(sheets);
            return;
        }
        let deleted: Vec<_> = self
            .cells
            .keys()
            .copied()
            .filter(|p| !sheets[p.sheet].cells.contains_key(&p.at))
            .collect();
        for place in deleted {
            self.edit(sheets, place);
        }
    }

    pub(crate) fn sheets_changed(&mut self, sheets: &[Sheet]) {
        if !self.cells.is_empty() {
            self.rebuild(sheets);
        }
    }

    /// Rebuilds even from an empty formula index, as when pasting a sheet with formulas.
    pub(crate) fn rebuild(&mut self, sheets: &[Sheet]) {
        self.rebuild_index(sheets, false);
        self.recalculate(sheets, self.cells.keys().copied().collect());
    }

    /// Renaming a table or header rewrites expressions in place. Keep the old
    /// values in Manual mode, since the inputs remain at the same coordinates.
    pub(crate) fn reindex(&mut self, sheets: &[Sheet]) {
        if self.mode == CalculationMode::Manual {
            self.rebuild_index(sheets, true);
        } else {
            self.rebuild(sheets);
        }
    }

    fn rebuild_index(&mut self, sheets: &[Sheet], keep_cache: bool) {
        let mut previous = if keep_cache {
            std::mem::take(&mut self.cells)
        } else {
            BTreeMap::new()
        };
        *self = Self {
            clock: self.clock,
            generation: self.generation + 1,
            mode: self.mode,
            names: std::mem::take(&mut self.names),
            ..Self::default()
        };
        for (sheet, data) in sheets.iter().enumerate() {
            for (&at, input) in &data.cells {
                if input.starts_with('=') {
                    let place = Place { sheet, at };
                    self.insert(place, input, sheets);
                    if let Some(old) = previous.remove(&place) {
                        self.keep_cached_value(place, old);
                    }
                }
            }
        }
    }

    fn keep_cached_value(&mut self, place: Place, old: Computed) {
        let current = self.cells.get_mut(&place).expect("formula was inserted");
        current.value = old.value;
        current.link = old.link;
        current.array = old.array;
        current.spilled = old.spilled;
        if current.array.is_some() {
            self.anchors.insert(place);
        }
    }

    pub(crate) fn renamed_inputs(
        &self,
        sheets: &[Sheet],
        old: &str,
        new: &str,
    ) -> Result<Vec<(Place, String)>, Error> {
        let old = old.to_lowercase();
        let written = if new.chars().all(name_char) {
            new.to_owned()
        } else {
            format!("'{}'", new.replace('\'', "''"))
        };
        let mut changes = Vec::new();
        for (&place, computed) in &self.cells {
            let input = &sheets[place.sheet].cells[&place.at];
            let mut rewritten = String::new();
            let mut start = 0;
            for (span, name) in &computed.formula.names {
                if *name == old {
                    rewritten.push_str(&input[start..span.start]);
                    rewritten.push_str(&written);
                    start = span.end;
                }
            }
            if start != 0 {
                rewritten.push_str(&input[start..]);
                let len = rewritten.chars().count();
                if len > MAX_INPUT_LEN {
                    return Err(Error::InputTooLong { len });
                }
                changes.push((place, rewritten));
            }
        }
        Ok(changes)
    }

    /// The inputs of formulas that refer to a renamed table or column, rewritten to the new
    /// name. One that would grow past what a cell holds is left as it is.
    pub(crate) fn renamed_table_inputs(
        &self,
        sheets: &[Sheet],
        change: &Rename,
    ) -> Vec<(Place, String)> {
        let mut changes = Vec::new();
        for (&place, computed) in &self.cells {
            if !computed.formula.names_tables() {
                continue;
            }
            let input = &sheets[place.sheet].cells[&place.at];
            let Some(tokens) = tokenize(input) else {
                continue;
            };
            let mut rewritten = String::new();
            let mut start = 0;
            for (i, token) in tokens.iter().enumerate() {
                let bare = token.kind == Kind::Word
                    && !tokens.get(i + 1).is_some_and(|t| t.kind == Kind::Open);
                if token.kind != Kind::Structured && !bare {
                    continue;
                }
                let own = || {
                    sheets[place.sheet]
                        .objects
                        .tables
                        .iter()
                        .find(|t| t.range.has(place.at))
                        .map(|t| t.name.as_str())
                };
                if let Some(text) = rewrite_token(&input[token.span.clone()], change, own) {
                    rewritten.push_str(&input[start..token.span.start]);
                    rewritten.push_str(&text);
                    start = token.span.end;
                }
            }
            if start != 0 {
                rewritten.push_str(&input[start..]);
                if rewritten.chars().count() <= MAX_INPUT_LEN {
                    changes.push((place, rewritten));
                }
            }
        }
        changes
    }

    /// After a table was added, removed, resized or retyped: what names tables is worked out
    /// again.
    pub(crate) fn tables_changed(&mut self, sheets: &[Sheet]) {
        if self.mode == CalculationMode::Manual {
            return;
        }
        let seeds: Vec<Place> = self
            .cells
            .iter()
            .filter(|(_, computed)| computed.formula.names_tables())
            .map(|(&place, _)| place)
            .collect();
        if !seeds.is_empty() {
            let dirty = self.affected(&seeds, &[]);
            self.recalculate(sheets, dirty);
        }
    }

    fn insert(&mut self, place: Place, input: &str, sheets: &[Sheet]) {
        let formula = compile(input, place, sheets, &self.names);
        let mut deps: Vec<Area> = formula.references().collect();
        deps.sort_unstable();
        deps.dedup();
        self.index(place, &deps);
        if formula
            .calls()
            .any(|f| f.spec().is_some_and(|spec| spec.volatile))
        {
            self.volatile.insert(place);
        }
        self.cells.insert(
            place,
            Computed {
                formula,
                value: Value::Empty,
                array: None,
                spilled: false,
                deps,
                link: None,
            },
        );
    }

    fn index(&mut self, place: Place, deps: &[Area]) {
        for &area in deps {
            if let Some(target) = area.single() {
                self.points.entry(target).or_default().insert(place);
            } else {
                self.ranges
                    .entry(area.sheet)
                    .or_default()
                    .insert((area, place));
            }
        }
    }

    fn unindex(&mut self, place: Place, deps: &[Area]) {
        for &area in deps {
            if let Some(target) = area.single() {
                remove(&mut self.points, target, &place);
            } else {
                remove(&mut self.ranges, area.sheet, &(area, place));
            }
        }
    }

    /// The formulas to work out again: `seeds` and what depends on them, and what depends on
    /// any cell of `areas`, including arrays that would spill over them.
    fn affected(&self, seeds: &[Place], areas: &[Area]) -> BTreeSet<Place> {
        let mut dirty = BTreeSet::new();
        let mut pending: Vec<Place> = seeds.to_vec();
        for &area in areas {
            let first = Place {
                sheet: area.sheet,
                at: area.first,
            };
            let last = Place {
                sheet: area.sheet,
                at: area.last,
            };
            for (target, dependents) in self.points.range(first..=last) {
                if area.contains(target.at) {
                    pending.extend(dependents);
                }
            }
            if let Some(ranges) = self.ranges.get(&area.sheet) {
                pending.extend(
                    ranges
                        .iter()
                        .filter(|(range, _)| range.intersects(area))
                        .map(|&(_, dependent)| dependent),
                );
            }
            pending.extend(self.anchors.iter().filter(|&&anchor| {
                self.cells[&anchor]
                    .footprint(anchor)
                    .is_some_and(|f| f.intersects(area) && f.first != area.first)
            }));
        }
        // Potential references (including untaken IF branches) only invalidate the cache.
        // Which references are actually read, and the presence of cycles, are decided by evaluation.
        while let Some(source) = pending.pop() {
            if !self.cells.contains_key(&source) || !dirty.insert(source) {
                continue;
            }
            if let Some(dependents) = self.points.get(&source) {
                pending.extend(dependents);
            }
            if let Some(ranges) = self.ranges.get(&source.sheet) {
                pending.extend(ranges.iter().filter_map(|(area, dependent)| {
                    area.contains(source.at).then_some(*dependent)
                }));
            }
        }
        dirty
    }

    pub(crate) fn calculate(&mut self, sheets: &[Sheet], scope: Option<usize>) {
        self.generation += 1;
        let cells = self
            .cells
            .keys()
            .copied()
            .filter(|place| scope.is_none_or(|sheet| place.sheet == sheet));
        self.recalculate_scoped(sheets, cells.collect(), scope);
    }

    fn recalculate(&mut self, sheets: &[Sheet], dirty: BTreeSet<Place>) {
        self.recalculate_scoped(sheets, dirty, None);
    }

    fn recalculate_scoped(
        &mut self,
        sheets: &[Sheet],
        mut dirty: BTreeSet<Place>,
        scope: Option<usize>,
    ) {
        for _ in 0..MAX_PASSES {
            let changed = self.pass(sheets, dirty);
            if changed.is_empty() {
                return;
            }
            dirty = self.affected(&[], &changed);
            if let Some(sheet) = scope {
                dirty.retain(|place| place.sheet == sheet);
            }
            if dirty.is_empty() {
                return;
            }
        }
    }

    /// The clock's time as a serial number, local time; day 0 without a clock.
    pub(crate) fn now(&self) -> f64 {
        self.clock.map_or(0.0, Clock::serial)
    }

    /// The clock's year, local time: what a date typed without one is in.
    pub(crate) fn this_year(&self) -> i32 {
        crate::numfmt::date_of(self.now()).0
    }

    /// What random numbers start from: the clock and the count of recalculations.
    fn seed(&self) -> u64 {
        self.clock
            .map_or(0, |clock| clock.unix_ms.to_bits())
            .wrapping_add(self.generation.wrapping_mul(0xD1B5_4A32_D192_ED03))
    }

    /// The value of a formula kept in no cell, as if it were at `place`, from the cells' current
    /// values. Every kept formula is worked out already, so it waits for none.
    pub(super) fn evaluate_alone(
        &self,
        sheets: &[Sheet],
        place: Place,
        formula: &Formula,
    ) -> Value {
        match self.answer_alone(sheets, place, formula, false) {
            Answer::Value(value) => value,
            Answer::Array(array) => array.values[0].clone(),
        }
    }

    /// Every value a formula gives, row by row: one, or an array's (a range's) all.
    pub(super) fn evaluate_alone_values(
        &self,
        sheets: &[Sheet],
        place: Place,
        formula: &Formula,
    ) -> Vec<Value> {
        match self.answer_alone(sheets, place, formula, true) {
            Answer::Value(value) => vec![value],
            Answer::Array(array) => array.values.clone(),
        }
    }

    fn answer_alone(
        &self,
        sheets: &[Sheet],
        place: Place,
        formula: &Formula,
        values: bool,
    ) -> Answer {
        let (pending, open, reads) = (BTreeSet::new(), BTreeMap::new(), Reads::default());
        let book = Book {
            sheets,
            cells: &self.cells,
            anchors: &self.anchors,
            pending: &pending,
            open: &open,
            reads: &reads,
            now: self.now(),
        };
        super::eval::set_this_year(self.this_year());
        let mut evaluation = if values {
            Evaluation::of_values(formula, place, self.seed())
        } else {
            Evaluation::new(formula, place, self.seed())
        };
        loop {
            match evaluation.run(formula, &book) {
                Step::Read(source) => evaluation.cycle(source),
                Step::Done(answer) => return answer,
            }
        }
    }

    /// Works out the dirty formulas. Gives the regions whose spilled values changed.
    fn pass(&mut self, sheets: &[Sheet], mut dirty: BTreeSet<Place>) -> Vec<Area> {
        let mut changed = Vec::new();
        let (now, seed) = (self.now(), self.seed());
        super::eval::set_this_year(self.this_year());
        if dirty.iter().any(|place| self.volatile.contains(place)) {
            self.volatile_day = Some(now.floor());
        }
        let mut walk = Walk::default();
        let reads = Reads::default();
        while let Some(&root) = dirty.first() {
            walk.enter(root, &self.cells[&root].formula, seed);
            loop {
                let Walk { frames, open, .. } = &mut walk;
                let Some(frame) = frames.last_mut() else {
                    break;
                };
                let book = Book {
                    sheets,
                    cells: &self.cells,
                    anchors: &self.anchors,
                    pending: &dirty,
                    open,
                    reads: &reads,
                    now,
                };
                match frame.eval.run(&self.cells[&frame.place].formula, &book) {
                    Step::Read(source) => {
                        if let Some(&index) = open.get(&source) {
                            frame.reaches(index);
                            frame.eval.cycle(source);
                        } else if dirty.contains(&source) {
                            walk.enter(source, &self.cells[&source].formula, seed);
                        }
                    }
                    Step::Done(answer) => {
                        let place = frame.place;
                        let read = frame.eval.read_areas().to_vec();
                        let link = frame.eval.link().map(str::to_owned);
                        let cyclic = walk.finish();
                        let answer = if cyclic {
                            Answer::Value(Value::Error(FormulaError::Reference))
                        } else {
                            answer
                        };
                        self.cells.get_mut(&place).expect("evaluated formula").link = link;
                        if let Some(region) = self.store(sheets, place, answer, read) {
                            changed.push(region);
                        }
                        dirty.remove(&place);
                    }
                }
            }
        }
        changed
    }

    /// Keeps a formula's answer. Gives the region of cells whose spilled values changed.
    fn store(
        &mut self,
        sheets: &[Sheet],
        place: Place,
        answer: Answer,
        read: Vec<Area>,
    ) -> Option<Area> {
        let computed = &self.cells[&place];
        let dynamic = computed.formula.computes_references();
        if dynamic {
            let old = computed.deps.clone();
            let mut deps: Vec<Area> = computed.formula.references().chain(read).collect();
            deps.sort_unstable();
            deps.dedup();
            self.unindex(place, &old);
            self.index(place, &deps);
            self.cells.get_mut(&place).expect("evaluated formula").deps = deps;
        }
        let (value, array) = match answer {
            Answer::Value(value) => (value, None),
            Answer::Array(array) => (array.values[0].clone(), Some(array)),
        };
        let spilled = array
            .as_ref()
            .is_some_and(|array| self.can_spill(sheets, place, array));
        let value = if array.is_some() && !spilled {
            Value::Error(FormulaError::Reference)
        } else {
            value
        };
        let computed = self.cells.get_mut(&place).expect("evaluated formula");
        let before = computed
            .footprint(place)
            .filter(|_| computed.spilled)
            .zip(computed.array.clone());
        computed.value = value;
        computed.array = array;
        computed.spilled = spilled;
        let after = computed
            .footprint(place)
            .filter(|_| computed.spilled)
            .zip(computed.array.clone());
        if computed.array.is_some() {
            self.anchors.insert(place);
        } else {
            self.anchors.remove(&place);
        }
        if before == after {
            return None;
        }
        let region = match (before, after) {
            (Some((a, _)), Some((b, _))) => Area {
                sheet: place.sheet,
                first: place.at,
                last: CellRef {
                    row: a.last.row.max(b.last.row),
                    col: a.last.col.max(b.last.col),
                },
            },
            (Some((a, _)), None) | (None, Some((a, _))) => a,
            (None, None) => return None,
        };
        Some(region)
    }

    /// Whether an array at `anchor` has room: inside the sheet, over no input and no other
    /// spilled array.
    fn can_spill(&self, sheets: &[Sheet], anchor: Place, array: &Array) -> bool {
        let fits = |start: u32, len: usize, max: u32| {
            u32::try_from(len).is_ok_and(|len| u64::from(start) + u64::from(len) <= u64::from(max))
        };
        if !fits(anchor.at.row, array.rows, MAX_ROWS) || !fits(anchor.at.col, array.cols, MAX_COLS)
        {
            return false;
        }
        let region = footprint(anchor, array);
        let inputs = sheets[anchor.sheet]
            .cells
            .range(region.first..=region.last)
            .any(|(&at, _)| at != anchor.at && region.contains(at));
        if inputs {
            return false;
        }
        !self.anchors.iter().any(|&other| {
            other != anchor
                && other.sheet == anchor.sheet
                && self.cells[&other].spilled
                && self.cells[&other]
                    .footprint(other)
                    .is_some_and(|f| f.intersects(region))
        })
    }
}

struct Frame {
    place: Place,
    index: usize,
    earliest: Option<usize>,
    eval: Evaluation,
}

impl Frame {
    fn reaches(&mut self, index: usize) {
        if index <= self.index {
            self.earliest = Some(self.earliest.map_or(index, |earliest| earliest.min(index)));
        }
    }
}

/// Iterative depth-first evaluation over the references actually read. Tarjan's open
/// component stack also keeps finished cells whose loop goes through an unfinished
/// ancestor: a later reference to one of those can add another cell to the same loop.
#[derive(Default)]
struct Walk {
    frames: Vec<Frame>,
    open: BTreeMap<Place, usize>,
    component: Vec<Place>,
    next_index: usize,
}

impl Walk {
    fn enter(&mut self, place: Place, formula: &Formula, seed: u64) {
        let index = self.next_index;
        self.next_index += 1;
        self.open.insert(place, index);
        self.component.push(place);
        self.frames.push(Frame {
            place,
            index,
            earliest: None,
            eval: Evaluation::new(formula, place, seed),
        });
    }

    /// Ends the top frame. True when its cell is in a loop.
    fn finish(&mut self) -> bool {
        let frame = self.frames.pop().expect("evaluated frame");
        let ancestor = frame.earliest.filter(|&index| index < frame.index);
        if ancestor.is_none() {
            while let Some(place) = self.component.pop() {
                self.open.remove(&place);
                if place == frame.place {
                    break;
                }
            }
        }
        if let Some(parent) = self.frames.last_mut()
            && let Some(index) = ancestor
        {
            parent.reaches(index);
        }
        frame.earliest.is_some()
    }
}

impl Formula {
    fn references(&self) -> impl Iterator<Item = Area> + '_ {
        self.nodes.iter().filter_map(|node| match node {
            Expr::Reference(area) => *area,
            _ => None,
        })
    }
}

fn remove<K: Copy + Ord, V: Ord>(map: &mut BTreeMap<K, BTreeSet<V>>, key: K, value: &V) {
    if let Some(set) = map.get_mut(&key) {
        set.remove(value);
        if set.is_empty() {
            map.remove(&key);
        }
    }
}
