//! Parsed formulas and their derived values. Nothing here is part of a workbook's file.

mod detached;
mod engine;
mod eval;
mod parse;
mod rewrite;

use std::ops::Range;

use crate::{CellRef, Value};

pub(crate) use detached::evaluate;
pub(crate) use engine::Formulas;
pub(crate) use rewrite::moved_input;
pub use rewrite::translate_formula;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct Place {
    pub sheet: usize,
    pub at: CellRef,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
struct Area {
    sheet: usize,
    first: CellRef,
    last: CellRef,
}

impl Area {
    fn contains(self, at: CellRef) -> bool {
        (self.first.row..=self.last.row).contains(&at.row)
            && (self.first.col..=self.last.col).contains(&at.col)
    }

    fn single(self) -> Option<Place> {
        (self.first == self.last).then_some(Place {
            sheet: self.sheet,
            at: self.first,
        })
    }
}

type Node = usize;

#[derive(Debug, Clone, PartialEq)]
enum Expr {
    Literal(Value),
    Reference(Option<Area>),
    Unary(Unary, Node),
    Binary(Binary, Node, Node),
    Call(Function, Vec<Node>),
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Unary {
    Negate,
    Positive,
    Percent,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Binary {
    Power,
    Multiply,
    Divide,
    Add,
    Subtract,
    Join,
    Equal,
    NotEqual,
    Less,
    Greater,
    LessEqual,
    GreaterEqual,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Function {
    Sum,
    Average,
    Min,
    Max,
    Count,
    CountA,
    If,
    And,
    Or,
    Not,
    Round,
    Abs,
    Concatenate,
    Len,
    Upper,
    Lower,
    Na,
    Unknown,
}

#[derive(Debug, Clone, PartialEq)]
struct Formula {
    nodes: Vec<Expr>,
    root: Node,
    /// Byte spans of sheet qualifiers, including quotes but not `!`, in the original input.
    names: Vec<(Range<usize>, String)>,
}

fn name_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}
