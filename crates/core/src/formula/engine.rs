//! Reverse dependencies and the value cache. These are rebuilt from inputs when sheet
//! names/indices change; ordinary edits only invalidate formulas reachable from the edit.

use std::collections::{BTreeMap, BTreeSet};

use crate::workbook::Sheet;
use crate::{Error, FormulaError, MAX_INPUT_LEN, Value};

use super::eval::{Evaluation, Step};
use super::{Area, Expr, Formula, Place, name_char};

#[derive(Debug, Clone, PartialEq)]
struct Computed {
    formula: Formula,
    value: Value,
}

#[derive(Debug, Default, Clone, PartialEq)]
pub(crate) struct Formulas {
    cells: BTreeMap<Place, Computed>,
    points: BTreeMap<Place, BTreeSet<Place>>,
    ranges: BTreeMap<usize, BTreeSet<(Area, Place)>>,
}

impl Formulas {
    pub(crate) fn value(&self, place: Place, input: &str) -> Value {
        self.cells.get(&place).map_or_else(
            || Value::parse(input).unwrap_or(Value::Empty),
            |computed| computed.value.clone(),
        )
    }

    pub(crate) fn edit(&mut self, sheets: &[Sheet], place: Place) {
        if let Some(old) = self.cells.remove(&place) {
            for area in old.formula.references() {
                if let Some(target) = area.single() {
                    remove(&mut self.points, target, &place);
                } else {
                    remove(&mut self.ranges, area.sheet, &(area, place));
                }
            }
        }
        if let Some(input) = sheets[place.sheet]
            .cells
            .get(&place.at)
            .filter(|s| s.starts_with('='))
        {
            self.insert(place, input, |name| {
                sheets.iter().position(|s| s.name.to_lowercase() == name)
            });
        }
        self.recalculate(sheets, self.affected(place));
    }

    pub(crate) fn sheets_changed(&mut self, sheets: &[Sheet]) {
        if self.cells.is_empty() {
            return;
        }
        let names: BTreeMap<_, _> = sheets
            .iter()
            .enumerate()
            .map(|(index, sheet)| (sheet.name.to_lowercase(), index))
            .collect();
        *self = Self::default();
        for (sheet, data) in sheets.iter().enumerate() {
            for (&at, input) in &data.cells {
                if input.starts_with('=') {
                    self.insert(Place { sheet, at }, input, |name| names.get(name).copied());
                }
            }
        }
        self.recalculate(sheets, self.cells.keys().copied().collect());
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

    fn insert(&mut self, place: Place, input: &str, resolve: impl Fn(&str) -> Option<usize>) {
        let formula = Formula::parse(input, place.sheet, resolve);
        for area in formula.references() {
            if let Some(target) = area.single() {
                self.points.entry(target).or_default().insert(place);
            } else {
                self.ranges
                    .entry(area.sheet)
                    .or_default()
                    .insert((area, place));
            }
        }
        self.cells.insert(
            place,
            Computed {
                formula,
                value: Value::Empty,
            },
        );
    }

    fn affected(&self, changed: Place) -> BTreeSet<Place> {
        let mut dirty = BTreeSet::new();
        let mut pending = vec![changed];
        // Potential references (including untaken IF branches) only invalidate the cache.
        // Which references are actually read, and the presence of cycles, are decided by evaluation.
        while let Some(source) = pending.pop() {
            if self.cells.contains_key(&source) && !dirty.insert(source) {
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

    fn recalculate(&mut self, sheets: &[Sheet], mut dirty: BTreeSet<Place>) {
        let mut walk = Walk::default();
        while let Some(&root) = dirty.first() {
            walk.enter(root, &self.cells[&root].formula);
            while let Some(frame) = walk.frames.last_mut() {
                match frame.eval.run(&self.cells[&frame.place].formula, sheets) {
                    Step::Read(source) => {
                        if let Some(&index) = walk.open.get(&source) {
                            frame.reaches(index);
                            frame.eval.read(Value::Error(FormulaError::Reference));
                        } else if dirty.contains(&source) {
                            walk.enter(source, &self.cells[&source].formula);
                        } else {
                            let value = sheets[source.sheet]
                                .cells
                                .get(&source.at)
                                .map_or(Value::Empty, |input| self.value(source, input));
                            frame.eval.read(value);
                        }
                    }
                    Step::Done(value) => {
                        let place = frame.place;
                        let value = walk.finish(value);
                        self.cells.get_mut(&place).expect("evaluated formula").value = value;
                        dirty.remove(&place);
                    }
                }
            }
        }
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
    fn enter(&mut self, place: Place, formula: &Formula) {
        let index = self.next_index;
        self.next_index += 1;
        self.open.insert(place, index);
        self.component.push(place);
        self.frames.push(Frame {
            place,
            index,
            earliest: None,
            eval: Evaluation::new(formula),
        });
    }

    fn finish(&mut self, result: Value) -> Value {
        let frame = self.frames.pop().expect("evaluated frame");
        let value = if frame.earliest.is_some() {
            Value::Error(FormulaError::Reference)
        } else {
            result
        };
        let ancestor = frame.earliest.filter(|&index| index < frame.index);
        if ancestor.is_none() {
            while let Some(place) = self.component.pop() {
                self.open.remove(&place);
                if place == frame.place {
                    break;
                }
            }
        }
        if let Some(parent) = self.frames.last_mut() {
            if let Some(index) = ancestor {
                parent.reaches(index);
            }
            parent.eval.read(value.clone());
        }
        value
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
