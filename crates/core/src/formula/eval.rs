//! Formula evaluation. Tasks can pause for an upstream cell without recursing into it.

use std::cmp::Ordering;

use crate::cell::is_decimal;
use crate::workbook::Sheet;
use crate::{FormulaError as Code, Value};

use super::{Area, Binary, Expr, Formula, Function, Node, Place, Unary};

type Result<T> = std::result::Result<T, Code>;

#[derive(Debug)]
enum Operand {
    Direct(Value),
    Cell(Value),
    Range(Area),
}

impl Operand {
    fn scalar(self) -> Result<Value> {
        match self {
            Self::Direct(Value::Error(code)) | Self::Cell(Value::Error(code)) => Err(code),
            Self::Direct(value) | Self::Cell(value) => Ok(value),
            Self::Range(_) => Err(Code::Value),
        }
    }
}

#[derive(Debug)]
enum Task {
    Enter(Node),
    Read(Place),
    Unary(Unary),
    Binary(Binary),
    Choose { yes: Node, no: Option<Node> },
    BranchValue,
    Expand,
    Call(Function, usize),
}

pub(super) enum Step {
    Read(Place),
    Done(Value),
}

pub(super) struct Evaluation {
    tasks: Vec<Task>,
    operands: Vec<Operand>,
}

impl Evaluation {
    pub(super) fn new(formula: &Formula) -> Self {
        Self {
            tasks: vec![Task::Enter(formula.root)],
            operands: Vec::new(),
        }
    }

    pub(super) fn read(&mut self, value: Value) {
        self.operands.push(Operand::Cell(value));
    }

    fn push(&mut self, result: Result<Value>) {
        self.operands
            .push(Operand::Direct(result.unwrap_or_else(Value::Error)));
    }

    fn scalar(&mut self) -> Result<Value> {
        self.operands
            .pop()
            .expect("operand of a parsed expression")
            .scalar()
    }

    pub(super) fn run(&mut self, formula: &Formula, sheets: &[Sheet]) -> Step {
        while let Some(task) = self.tasks.pop() {
            match task {
                Task::Enter(node) => self.enter(&formula.nodes[node]),
                Task::Read(place) => return Step::Read(place),
                Task::Unary(op) => {
                    let result = self.scalar().and_then(|value| op.apply(&value));
                    self.push(result);
                }
                Task::Binary(op) => {
                    let right = self.scalar();
                    let left = self.scalar();
                    self.push(left.and_then(|left| op.apply(left, right?)));
                }
                Task::Choose { yes, no } => match self.scalar().and_then(|value| truth(&value)) {
                    Ok(true) => self.tasks.push(Task::Enter(yes)),
                    Ok(false) => match no {
                        Some(no) => self.tasks.push(Task::Enter(no)),
                        None => self.push(Ok(Value::Bool(false))),
                    },
                    Err(code) => self.push(Err(code)),
                },
                Task::BranchValue => {
                    let operand = self.operands.last_mut().expect("result of IF");
                    if let Operand::Cell(value) = operand {
                        // A function returning a scalar supplies a computed argument, not a
                        // cell reference, to a surrounding aggregate.
                        *operand = Operand::Direct(std::mem::replace(value, Value::Empty));
                    }
                }
                Task::Expand => self.expand(sheets),
                Task::Call(function, base) => {
                    let result = function.apply(self.operands.drain(base..));
                    self.push(result);
                }
            }
        }
        Step::Done(self.scalar().unwrap_or_else(Value::Error))
    }

    fn enter(&mut self, expr: &Expr) {
        match expr {
            Expr::Literal(value) => self.push(Ok(value.clone())),
            Expr::Reference(None) => self.push(Err(Code::Reference)),
            Expr::Reference(Some(area)) => match area.single() {
                Some(place) => self.tasks.push(Task::Read(place)),
                None => self.operands.push(Operand::Range(*area)),
            },
            Expr::Unary(op, node) => {
                self.tasks.push(Task::Unary(*op));
                self.tasks.push(Task::Enter(*node));
            }
            Expr::Binary(op, left, right) => {
                self.tasks.push(Task::Binary(*op));
                self.tasks.push(Task::Enter(*right));
                self.tasks.push(Task::Enter(*left));
            }
            Expr::Call(Function::Unknown, _) => self.push(Err(Code::Name)),
            Expr::Call(function, args) if !function.accepts_arity(args.len()) => {
                self.push(Err(Code::NotAvailable));
            }
            Expr::Call(Function::If, args) => {
                self.tasks.push(Task::BranchValue);
                self.tasks.push(Task::Choose {
                    yes: args[1],
                    no: args.get(2).copied(),
                });
                self.tasks.push(Task::Enter(args[0]));
            }
            Expr::Call(function, args) => {
                self.tasks.push(Task::Call(*function, self.operands.len()));
                for &node in args.iter().rev() {
                    if function.accepts_ranges() {
                        self.tasks.push(Task::Expand);
                    }
                    self.tasks.push(Task::Enter(node));
                }
            }
        }
    }

    fn expand(&mut self, sheets: &[Sheet]) {
        match self.operands.pop().expect("argument of a parsed call") {
            Operand::Range(area) => {
                // Empty cells contribute nothing to the range-taking functions. Scan stored
                // cells, not every coordinate in a potentially full-sheet rectangle.
                self.tasks.extend(
                    sheets[area.sheet]
                        .cells
                        .range(area.first..=area.last)
                        .rev()
                        .filter(|(at, _)| area.contains(**at))
                        .map(|(&at, _)| {
                            Task::Read(Place {
                                sheet: area.sheet,
                                at,
                            })
                        }),
                );
            }
            operand => self.operands.push(operand),
        }
    }
}

fn finite(n: f64) -> Result<Value> {
    if n.is_finite() {
        Ok(Value::Number(n))
    } else {
        Err(Code::Number)
    }
}

fn number(value: &Value) -> Result<f64> {
    match value {
        Value::Number(n) => Ok(*n),
        Value::Bool(b) => Ok(f64::from(*b)),
        Value::Empty => Ok(0.0),
        Value::Text(text) => numeric_text(text),
        Value::Error(code) => Err(*code),
    }
}

fn numeric_text(text: &str) -> Result<f64> {
    let text = text.trim();
    let percent = text.strip_suffix('%');
    let body = percent.map_or(text, str::trim_end);
    if !is_decimal(body) {
        return Err(Code::Value);
    }
    let n: f64 = body.parse().map_err(|_| Code::Value)?;
    if !n.is_finite() {
        return Err(Code::Number);
    }
    Ok(if percent.is_some() { n / 100.0 } else { n })
}

fn text(value: Value) -> Result<String> {
    match value {
        Value::Text(s) => Ok(s),
        Value::Number(n) => Ok(if n == 0.0 { "0".into() } else { n.to_string() }),
        Value::Bool(b) => Ok(if b { "TRUE" } else { "FALSE" }.into()),
        Value::Empty => Ok(String::new()),
        Value::Error(code) => Err(code),
    }
}

// Sheets' result limit also bounds formulas that repeatedly concatenate their own results.
const MAX_TEXT_RESULT: usize = 50_000;

#[derive(Default)]
struct TextOutput {
    value: String,
    chars: usize,
}

impl TextOutput {
    fn append(&mut self, part: &str) -> Result<()> {
        self.chars += part.chars().count();
        if self.chars > MAX_TEXT_RESULT {
            return Err(Code::Value);
        }
        self.value.push_str(part);
        Ok(())
    }
}

fn bounded_text(value: String) -> Result<Value> {
    if value.chars().count() > MAX_TEXT_RESULT {
        Err(Code::Value)
    } else {
        Ok(Value::Text(value))
    }
}

fn truth(value: &Value) -> Result<bool> {
    match value {
        Value::Bool(b) => Ok(*b),
        Value::Number(n) => Ok(*n != 0.0),
        Value::Empty => Ok(false),
        Value::Text(_) => Err(Code::Value),
        Value::Error(code) => Err(*code),
    }
}

fn compare(left: &Value, right: &Value) -> Result<Ordering> {
    use Ordering::{Equal, Greater, Less};
    use Value as V;
    match (left, right) {
        (V::Error(code), _) | (_, V::Error(code)) => Err(*code),
        (V::Number(a), V::Number(b)) => a.partial_cmp(b).ok_or(Code::Number),
        (V::Text(a), V::Text(b)) => Ok(a.to_lowercase().cmp(&b.to_lowercase())),
        (V::Bool(a), V::Bool(b)) => Ok(a.cmp(b)),
        (V::Empty, V::Number(_)) => compare(&V::Number(0.0), right),
        (V::Empty, V::Bool(_)) => compare(&V::Bool(false), right),
        (V::Empty, V::Text(b)) => Ok(if b.is_empty() { Equal } else { Less }),
        (V::Empty, V::Empty) => Ok(Equal),
        (_, V::Empty) => Ok(compare(right, left)?.reverse()),
        (V::Number(_), _) | (V::Text(_), V::Bool(_)) => Ok(Less),
        (V::Bool(_), _) | (V::Text(_), V::Number(_)) => Ok(Greater),
    }
}

impl Unary {
    fn apply(self, value: &Value) -> Result<Value> {
        let n = number(value)?;
        finite(match self {
            Self::Negate => -n,
            Self::Positive => n,
            Self::Percent => n / 100.0,
        })
    }
}

impl Binary {
    fn apply(self, left: Value, right: Value) -> Result<Value> {
        match self {
            Self::Join => bounded_text(text(left)? + &text(right)?),
            Self::Equal
            | Self::NotEqual
            | Self::Less
            | Self::Greater
            | Self::LessEqual
            | Self::GreaterEqual => {
                let order = compare(&left, &right)?;
                Ok(Value::Bool(match self {
                    Self::Equal => order.is_eq(),
                    Self::NotEqual => order.is_ne(),
                    Self::Less => order.is_lt(),
                    Self::Greater => order.is_gt(),
                    Self::LessEqual => order.is_le(),
                    Self::GreaterEqual => order.is_ge(),
                    _ => unreachable!(),
                }))
            }
            _ => {
                let (a, b) = (number(&left)?, number(&right)?);
                finite(match self {
                    Self::Add => a + b,
                    Self::Subtract => a - b,
                    Self::Multiply => a * b,
                    Self::Divide if b == 0.0 => return Err(Code::DivideByZero),
                    Self::Divide => a / b,
                    Self::Power if a == 0.0 && b < 0.0 => return Err(Code::DivideByZero),
                    Self::Power => a.powf(b),
                    _ => unreachable!(),
                })
            }
        }
    }
}

// Shift the decimal significand rather than multiplying by a binary approximation: for
// example, 1.005 must round to 1.01 at two places, not cross below the halfway point.
fn round(n: f64, places: f64) -> Result<Value> {
    if n == 0.0 || places >= 340.0 {
        return finite(n);
    }
    if places <= -340.0 {
        return finite(0.0);
    }
    let places = places as i32;
    let scientific = format!("{:e}", n.abs());
    let (mantissa, exponent) = scientific.split_once('e').expect("scientific notation");
    let exponent: i32 = exponent.parse().expect("scientific exponent");
    let digits = mantissa.replace('.', "");
    let Ok(kept) = usize::try_from(exponent + places + 1) else {
        return finite(0.0);
    };
    if kept >= digits.len() {
        return finite(n);
    }
    let units: u64 = if kept == 0 {
        0
    } else {
        digits[..kept].parse().expect("significand digits")
    };
    let rounded = units + u64::from(digits.as_bytes()[kept] >= b'5');
    let result: f64 = format!("{rounded}e{}", -places)
        .parse()
        .map_err(|_| Code::Number)?;
    finite(result.copysign(n))
}

impl Function {
    fn accepts_arity(self, n: usize) -> bool {
        match self {
            Self::If => (2..=3).contains(&n),
            Self::Round => (1..=2).contains(&n),
            Self::Not | Self::Abs | Self::Len | Self::Upper | Self::Lower => n == 1,
            Self::Na => n == 0,
            _ => n > 0,
        }
    }

    fn accepts_ranges(self) -> bool {
        matches!(
            self,
            Self::Sum
                | Self::Average
                | Self::Min
                | Self::Max
                | Self::Count
                | Self::CountA
                | Self::And
                | Self::Or
                | Self::Concatenate
        )
    }

    fn apply(self, mut args: impl Iterator<Item = Operand>) -> Result<Value> {
        match self {
            Self::Sum | Self::Average | Self::Min | Self::Max | Self::Count => {
                self.numeric_aggregate(args)
            }
            Self::CountA => {
                let mut count = 0.0;
                for arg in args {
                    if !matches!(arg.scalar()?, Value::Empty) {
                        count += 1.0;
                    }
                }
                finite(count)
            }
            Self::And | Self::Or => {
                let mut found = false;
                let mut result = self == Self::And;
                for arg in args {
                    let referenced = matches!(arg, Operand::Cell(_));
                    let value = arg.scalar()?;
                    if referenced && matches!(value, Value::Empty | Value::Text(_)) {
                        continue;
                    }
                    found = true;
                    let b = truth(&value)?;
                    if self == Self::And {
                        result &= b;
                    } else {
                        result |= b;
                    }
                }
                if found {
                    Ok(Value::Bool(result))
                } else {
                    Err(Code::Value)
                }
            }
            Self::Concatenate => {
                let mut output = TextOutput::default();
                for arg in args {
                    output.append(&text(arg.scalar()?)?)?;
                }
                Ok(Value::Text(output.value))
            }
            Self::Na => Err(Code::NotAvailable),
            _ => self.scalar_function(&mut args),
        }
    }

    fn scalar_function(self, args: &mut impl Iterator<Item = Operand>) -> Result<Value> {
        let first = args.next().expect("validated function arity").scalar()?;
        match self {
            Self::Not => Ok(Value::Bool(!truth(&first)?)),
            Self::Round => {
                let places = args
                    .next()
                    .map(Operand::scalar)
                    .transpose()?
                    .unwrap_or(Value::Empty);
                round(number(&first)?, number(&places)?)
            }
            Self::Abs => finite(number(&first)?.abs()),
            Self::Len => {
                let count = text(first)?.chars().count();
                // A string on the supported 32-bit wasm and native platforms fits exactly.
                finite(f64::from(u32::try_from(count).map_err(|_| Code::Number)?))
            }
            Self::Upper => bounded_text(text(first)?.to_uppercase()),
            Self::Lower => bounded_text(text(first)?.to_lowercase()),
            _ => unreachable!("not a scalar function"),
        }
    }

    fn numeric_aggregate(self, args: impl Iterator<Item = Operand>) -> Result<Value> {
        let mut result: f64 = 0.0;
        let mut count = 0.0;
        for arg in args {
            let direct = matches!(arg, Operand::Direct(_));
            let n = match arg.scalar()? {
                Value::Number(n) => n,
                value if direct && self != Self::Count && !matches!(value, Value::Empty) => {
                    number(&value)?
                }
                _ => continue,
            };
            result = match self {
                Self::Sum | Self::Average => result + n,
                Self::Min if count != 0.0 => result.min(n),
                Self::Max if count != 0.0 => result.max(n),
                _ => n,
            };
            count += 1.0;
        }
        match self {
            Self::Average if count == 0.0 => Err(Code::DivideByZero),
            Self::Average => finite(result / count),
            Self::Count => finite(count),
            _ => finite(result),
        }
    }
}
