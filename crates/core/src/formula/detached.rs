//! A formula evaluated on its own, as if in a cell of a sheet, without being kept in one: a
//! filter's custom formula. It reads the cells' current values and changes nothing.

use crate::Value;
use crate::sheet::Sheet;

use super::eval::{Evaluation, Step};
use super::{Formula, Formulas, Place};

/// The value `input` (a formula, `=...`) has on the sheet at `sheet`, its relative references
/// read from where they point.
pub(crate) fn evaluate(formulas: &Formulas, sheets: &[Sheet], sheet: usize, input: &str) -> Value {
    let formula = Formula::parse(input, sheet, |name| {
        sheets.iter().position(|s| s.name.to_lowercase() == name)
    });
    let mut evaluation = Evaluation::new(&formula);
    loop {
        match evaluation.run(&formula, sheets) {
            // Every cell's value is current: an applied operation recalculates what it changed.
            Step::Read(source @ Place { sheet, at }) => evaluation.read(
                sheets[sheet]
                    .cells
                    .get(&at)
                    .map_or(Value::Empty, |input| formulas.value(source, input)),
            ),
            Step::Done(value) => return value,
        }
    }
}
