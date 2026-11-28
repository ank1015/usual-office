//! Criteria, as `COUNTIF` and the other conditional functions take them: a value, or a text
//! such as `">5"`, `"<>done"` or `"a*"` (with `*`, `?` and `~` as wildcards).

use crate::{FormulaError as Code, Value};

use super::super::engine::Book;
use super::super::eval::{Result, numeric_text};
use super::{Grid, Item};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Op {
    Equal,
    NotEqual,
    Less,
    Greater,
    LessEqual,
    GreaterEqual,
}

#[derive(Debug, Clone)]
enum Target {
    Number(f64),
    Bool(bool),
    /// Lowercase, with its wildcards.
    Text(String),
    /// `"="`: only empty cells.
    Blank,
}

#[derive(Debug, Clone)]
pub(super) struct Criterion {
    op: Op,
    target: Target,
}

impl Criterion {
    pub(super) fn new(value: &Value) -> Self {
        let equal = |target| Self {
            op: Op::Equal,
            target,
        };
        let text = match value {
            Value::Number(n) => return equal(Target::Number(*n)),
            Value::Bool(b) => return equal(Target::Bool(*b)),
            Value::Empty | Value::Error(_) => return equal(Target::Text(String::new())),
            Value::Text(text) => text,
        };
        let (op, rest) = [
            ("<=", Op::LessEqual),
            (">=", Op::GreaterEqual),
            ("<>", Op::NotEqual),
            ("<", Op::Less),
            (">", Op::Greater),
            ("=", Op::Equal),
        ]
        .into_iter()
        .find_map(|(prefix, op)| text.strip_prefix(prefix).map(|rest| (Some(op), rest)))
        .unwrap_or((None, text));
        let target = if rest.is_empty() {
            if op.is_some() {
                Target::Blank
            } else {
                Target::Text(String::new())
            }
        } else if let Ok(n) = numeric_text(rest) {
            Target::Number(n)
        } else if rest.eq_ignore_ascii_case("true") {
            Target::Bool(true)
        } else if rest.eq_ignore_ascii_case("false") {
            Target::Bool(false)
        } else {
            Target::Text(rest.to_lowercase())
        };
        Self {
            op: op.unwrap_or(Op::Equal),
            target,
        }
    }

    pub(super) fn matches(&self, value: &Value) -> bool {
        use std::cmp::Ordering;
        if self.op == Op::NotEqual {
            return !Self {
                op: Op::Equal,
                target: self.target.clone(),
            }
            .matches(value);
        }
        let order = match (&self.target, value) {
            (Target::Blank, value) => return matches!(value, Value::Empty),
            (Target::Text(pattern), Value::Empty) if self.op == Op::Equal => {
                return pattern.is_empty();
            }
            (Target::Text(pattern), Value::Text(text)) if self.op == Op::Equal => {
                return wildcard_match(pattern, &text.to_lowercase());
            }
            (Target::Number(n), Value::Number(m)) => m.partial_cmp(n),
            (Target::Bool(b), Value::Bool(c)) => Some(c.cmp(b)),
            (Target::Text(t), Value::Text(text)) => Some(text.to_lowercase().as_str().cmp(t)),
            _ => None,
        };
        order.is_some_and(|order| match self.op {
            Op::Equal => order == Ordering::Equal,
            Op::Less => order == Ordering::Less,
            Op::Greater => order == Ordering::Greater,
            Op::LessEqual => order != Ordering::Greater,
            Op::GreaterEqual => order != Ordering::Less,
            Op::NotEqual => unreachable!("handled above"),
        })
    }
}

/// Whether a text has wildcards in it.
pub(super) fn has_wildcards(pattern: &str) -> bool {
    pattern.contains(['*', '?', '~'])
}

/// Whether `text` matches `pattern`, where `*` is any run of characters, `?` any one, and `~`
/// makes the next character itself. Both are compared as given: lowercase them to ignore case.
pub(super) fn wildcard_match(pattern: &str, text: &str) -> bool {
    #[derive(Clone, Copy, PartialEq)]
    enum Token {
        Char(char),
        One,
        Any,
    }
    let mut tokens = Vec::new();
    let mut chars = pattern.chars();
    while let Some(c) = chars.next() {
        tokens.push(match c {
            '~' => match chars.next() {
                Some(next) => Token::Char(next),
                None => Token::Char('~'),
            },
            '*' => Token::Any,
            '?' => Token::One,
            c => Token::Char(c),
        });
    }
    let text: Vec<char> = text.chars().collect();
    // Greedy matching that backtracks to the last `*`: linear in practice, never exponential.
    let (mut p, mut t) = (0, 0);
    let mut star: Option<(usize, usize)> = None;
    while t < text.len() {
        match tokens.get(p) {
            Some(Token::Any) => {
                star = Some((p, t));
                p += 1;
            }
            Some(Token::One) => {
                p += 1;
                t += 1;
            }
            Some(Token::Char(c)) if *c == text[t] => {
                p += 1;
                t += 1;
            }
            _ => match star {
                Some((sp, st)) => {
                    p = sp + 1;
                    t = st + 1;
                    star = Some((sp, st + 1));
                }
                None => return false,
            },
        }
    }
    tokens[p..].iter().all(|token| *token == Token::Any)
}

/// Where in ranges of one shape every criterion holds.
pub(super) struct Matches {
    /// The other range's values there, row by row, empty ones left out.
    pub(super) values: Vec<Value>,
    /// How many positions match, empty ones included.
    pub(super) count: usize,
}

/// The positions where each range's value meets its criterion, with the values there of
/// `extra`, a range of the same shape. Only cells with values are visited: positions where
/// every range is empty are counted together.
pub(super) fn matching(
    book: &Book,
    pairs: &[(Grid, Criterion)],
    extra: Option<&Grid>,
) -> Result<Matches> {
    let (rows, cols) = (pairs[0].0.rows(), pairs[0].0.cols());
    if pairs
        .iter()
        .any(|(g, _)| g.rows() != rows || g.cols() != cols)
        || extra.is_some_and(|g| g.rows() != rows || g.cols() != cols)
    {
        return Err(Code::Value);
    }
    let mut lists: Vec<Vec<Item>> = pairs.iter().map(|(grid, _)| grid.items(book)).collect();
    if let Some(grid) = extra {
        lists.push(grid.items(book));
    }
    // Each list is row by row: merge them, one position at a time.
    let mut heads = vec![0; lists.len()];
    let (mut visited, mut count) = (0, 0);
    let mut values = Vec::new();
    let empty = Value::Empty;
    loop {
        let next = lists
            .iter()
            .zip(&heads)
            .filter_map(|(list, &head)| list.get(head).map(|item| (item.row, item.col)))
            .min();
        let Some(at) = next else {
            break;
        };
        visited += 1;
        let mut holds = true;
        let mut wanted = None;
        for (i, list) in lists.iter().enumerate() {
            let value = match list.get(heads[i]) {
                Some(item) if (item.row, item.col) == at => {
                    heads[i] += 1;
                    &item.value
                }
                _ => &empty,
            };
            match pairs.get(i) {
                Some((_, criterion)) => holds &= criterion.matches(value),
                None if !matches!(value, Value::Empty) => wanted = Some(value.clone()),
                None => {}
            }
        }
        if holds {
            count += 1;
            values.extend(wanted);
        }
    }
    if pairs.iter().all(|(_, c)| c.matches(&Value::Empty)) {
        count += rows.saturating_mul(cols) - visited;
    }
    Ok(Matches { values, count })
}
