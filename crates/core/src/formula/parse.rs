//! A1 syntax and operator precedence. Parsing uses a stack of groups instead of the call stack.

use std::ops::Range;

use crate::{CellRef, FormulaError, MAX_COLS, MAX_ROWS, Value};

use super::{Area, Binary, Expr, Formula, Function, Node, Unary, name_char};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    Number,
    Word,
    SheetName,
    QuotedSheet,
    Text,
    Open,
    Close,
    Comma,
    Bang,
    Colon,
    Plus,
    Minus,
    Percent,
    Power,
    Star,
    Slash,
    Ampersand,
    Equal,
    NotEqual,
    Less,
    Greater,
    LessEqual,
    GreaterEqual,
}

struct Token {
    kind: Kind,
    span: Range<usize>,
}

fn word_char(c: char) -> bool {
    name_char(c) || c == '$'
}

fn quoted_len(text: &str, quote: char) -> Option<usize> {
    let mut end = 1;
    loop {
        end += text[end..].find(quote)? + 1;
        if !text[end..].starts_with(quote) {
            return Some(end);
        }
        end += 1;
    }
}

fn digits(text: &str) -> usize {
    text.bytes().take_while(u8::is_ascii_digit).count()
}

fn number_len(text: &str) -> usize {
    let mut end = digits(text);
    if text[end..].starts_with('.') {
        end += 1 + digits(&text[end + 1..]);
    }
    if let Some(exponent) = text[end..].strip_prefix(['e', 'E']) {
        let unsigned = exponent.strip_prefix(['+', '-']).unwrap_or(exponent);
        let count = digits(unsigned);
        if count != 0 {
            end += 1 + exponent.len() - unsigned.len() + count;
        }
    }
    end
}

fn token_at(text: &str) -> Option<(Kind, usize)> {
    use Kind as K;
    for (op, kind) in [
        ("<>", K::NotEqual),
        ("<=", K::LessEqual),
        (">=", K::GreaterEqual),
    ] {
        if text.starts_with(op) {
            return Some((kind, op.len()));
        }
    }
    let first = text.chars().next()?;
    if matches!(first, '\'' | '"') {
        let kind = if first == '\'' {
            K::QuotedSheet
        } else {
            K::Text
        };
        return Some((kind, quoted_len(text, first)?));
    }
    // A sheet name can start with a digit or look like an address or boolean.
    if name_char(first) {
        let end = text.find(|c| !name_char(c)).unwrap_or(text.len());
        if text[end..].trim_start().starts_with('!') {
            return Some((K::SheetName, end));
        }
    }
    if first.is_ascii_digit() || first == '.' && digits(&text[1..]) != 0 {
        return Some((K::Number, number_len(text)));
    }
    if word_char(first) {
        return Some((K::Word, text.find(|c| !word_char(c)).unwrap_or(text.len())));
    }
    let kind = match first {
        '(' => K::Open,
        ')' => K::Close,
        ',' => K::Comma,
        '!' => K::Bang,
        ':' => K::Colon,
        '+' => K::Plus,
        '-' => K::Minus,
        '%' => K::Percent,
        '^' => K::Power,
        '*' => K::Star,
        '/' => K::Slash,
        '&' => K::Ampersand,
        '=' => K::Equal,
        '<' => K::Less,
        '>' => K::Greater,
        _ => return None,
    };
    Some((kind, 1))
}

fn tokenize(input: &str) -> Option<Vec<Token>> {
    let mut tokens = Vec::new();
    let mut rest = &input[1..]; // The caller has already matched the leading '='.
    loop {
        rest = rest.trim_start();
        if rest.is_empty() {
            return Some(tokens);
        }
        let start = input.len() - rest.len();
        let (kind, len) = token_at(rest)?;
        tokens.push(Token {
            kind,
            span: start..start + len,
        });
        rest = &rest[len..];
    }
}

#[derive(Clone, Copy)]
enum Operator {
    Unary(Unary),
    Binary(Binary, u8),
}

impl Operator {
    fn priority(self) -> u8 {
        match self {
            Self::Unary(_) => 7,
            Self::Binary(_, priority) => priority,
        }
    }
}

impl Kind {
    fn binary(self) -> Option<Operator> {
        use Binary as B;
        let (op, priority) = match self {
            Self::Power => (B::Power, 6),
            Self::Star => (B::Multiply, 5),
            Self::Slash => (B::Divide, 5),
            Self::Plus => (B::Add, 4),
            Self::Minus => (B::Subtract, 4),
            Self::Ampersand => (B::Join, 3),
            Self::Equal => (B::Equal, 2),
            Self::NotEqual => (B::NotEqual, 2),
            Self::Less => (B::Less, 2),
            Self::Greater => (B::Greater, 2),
            Self::LessEqual => (B::LessEqual, 2),
            Self::GreaterEqual => (B::GreaterEqual, 2),
            _ => return None,
        };
        Some(Operator::Binary(op, priority))
    }
}

#[derive(Clone, Copy)]
enum Group {
    Root,
    Parentheses,
    Call(Function),
}

struct Level {
    group: Group,
    args: Vec<Node>,
    terms: Vec<Node>,
    operators: Vec<Operator>,
    needs_term: bool,
}

impl Level {
    fn new(group: Group) -> Self {
        Self {
            group,
            args: Vec::new(),
            terms: Vec::new(),
            operators: Vec::new(),
            needs_term: true,
        }
    }

    fn push(&mut self, node: Node) {
        self.terms.push(node);
        self.needs_term = false;
    }

    fn reduce(&mut self, priority: u8, formula: &mut Formula) -> Option<()> {
        while self
            .operators
            .last()
            .is_some_and(|op| op.priority() >= priority)
        {
            let right = self.terms.pop()?;
            let node = match self.operators.pop()? {
                Operator::Unary(op) => Expr::Unary(op, right),
                Operator::Binary(op, _) => Expr::Binary(op, self.terms.pop()?, right),
            };
            self.push(formula.push(node));
        }
        Some(())
    }

    fn finish(&mut self, formula: &mut Formula) -> Option<Node> {
        if self.needs_term {
            return None;
        }
        self.reduce(0, formula)?;
        self.needs_term = true;
        self.terms.pop()
    }
}

impl Function {
    fn named(name: &str) -> Self {
        match name.to_ascii_uppercase().as_str() {
            "SUM" => Self::Sum,
            "AVERAGE" => Self::Average,
            "MIN" => Self::Min,
            "MAX" => Self::Max,
            "COUNT" => Self::Count,
            "COUNTA" => Self::CountA,
            "IF" => Self::If,
            "AND" => Self::And,
            "OR" => Self::Or,
            "NOT" => Self::Not,
            "ROUND" => Self::Round,
            "ABS" => Self::Abs,
            "CONCATENATE" => Self::Concatenate,
            "LEN" => Self::Len,
            "UPPER" => Self::Upper,
            "LOWER" => Self::Lower,
            "NA" => Self::Na,
            _ => Self::Unknown,
        }
    }
}

/// A range endpoint as written, before checking the grid limits. Saturating arithmetic makes
/// even an address too large for an integer a reference error, not a syntax error.
#[derive(Clone, Copy)]
enum End {
    Cell(u32, u32),
    Row(u32),
    Column(u32),
}

impl End {
    fn parse(text: &str) -> Option<Self> {
        let text = text.strip_prefix('$').unwrap_or(text);
        let split = text.bytes().take_while(u8::is_ascii_alphabetic).count();
        let (letters, tail) = text.split_at(split);
        let row = if letters.is_empty() {
            tail
        } else {
            tail.strip_prefix('$').unwrap_or(tail)
        };
        if !row.is_empty() && digits(row) == row.len() {
            let row = row.parse().unwrap_or(u32::MAX);
            if letters.is_empty() {
                return Some(Self::Row(row));
            }
            return Some(Self::Cell(row, col_number(letters)));
        }
        if !letters.is_empty() && tail.is_empty() {
            return Some(Self::Column(col_number(letters)));
        }
        None
    }

    fn area(self, other: Self, sheet: Option<usize>) -> Option<Area> {
        let (row1, col1, row2, col2) = match (self, other) {
            (Self::Cell(r1, c1), Self::Cell(r2, c2)) => (r1, c1, r2, c2),
            (Self::Row(r1), Self::Row(r2)) => (r1, 1, r2, MAX_COLS),
            (Self::Column(c1), Self::Column(c2)) => (1, c1, MAX_ROWS, c2),
            _ => return None,
        };
        if row1.min(row2) == 0
            || row1.max(row2) > MAX_ROWS
            || col1.min(col2) == 0
            || col1.max(col2) > MAX_COLS
        {
            return None;
        }
        Some(Area {
            sheet: sheet?,
            first: CellRef {
                row: row1.min(row2) - 1,
                col: col1.min(col2) - 1,
            },
            last: CellRef {
                row: row1.max(row2) - 1,
                col: col1.max(col2) - 1,
            },
        })
    }
}

fn col_number(letters: &str) -> u32 {
    letters.bytes().fold(0u32, |n, c| {
        n.saturating_mul(26)
            .saturating_add(u32::from(c.to_ascii_uppercase() - b'A' + 1))
    })
}

struct Parser<'a, F> {
    input: &'a str,
    tokens: std::vec::IntoIter<Token>,
    local_sheet: usize,
    resolve: F,
    formula: Formula,
}

impl<F: Fn(&str) -> Option<usize>> Parser<'_, F> {
    fn next_is(&self, kind: Kind) -> bool {
        self.tokens
            .as_slice()
            .first()
            .is_some_and(|token| token.kind == kind)
    }

    fn parse(mut self) -> Option<Formula> {
        let mut levels = vec![Level::new(Group::Root)];
        while let Some(token) = self.tokens.next() {
            let level = levels.last_mut()?;
            match token.kind {
                Kind::Close => {
                    let mut closed = levels.pop()?;
                    let node = match closed.group {
                        Group::Root => return None,
                        Group::Parentheses => closed.finish(&mut self.formula)?,
                        Group::Call(function) => {
                            if !closed.needs_term {
                                let arg = closed.finish(&mut self.formula)?;
                                closed.args.push(arg);
                            } else if !closed.args.is_empty() || !closed.operators.is_empty() {
                                return None;
                            }
                            self.formula.push(Expr::Call(function, closed.args))
                        }
                    };
                    levels.last_mut()?.push(node);
                }
                Kind::Comma if matches!(level.group, Group::Call(_)) => {
                    let arg = level.finish(&mut self.formula)?;
                    level.args.push(arg);
                }
                Kind::Open if level.needs_term => levels.push(Level::new(Group::Parentheses)),
                Kind::Word if level.needs_term && self.next_is(Kind::Open) => {
                    self.tokens.next();
                    let name = &self.input[token.span];
                    if !name.chars().all(name_char) {
                        return None;
                    }
                    levels.push(Level::new(Group::Call(Function::named(name))));
                }
                Kind::Plus | Kind::Minus if level.needs_term => {
                    let op = if token.kind == Kind::Minus {
                        Unary::Negate
                    } else {
                        Unary::Positive
                    };
                    level.operators.push(Operator::Unary(op));
                }
                _ if level.needs_term => {
                    let term = self.term(token)?;
                    level.push(self.formula.push(term));
                }
                Kind::Percent => {
                    level.reduce(7, &mut self.formula)?;
                    let node = Expr::Unary(Unary::Percent, level.terms.pop()?);
                    level.push(self.formula.push(node));
                }
                _ => {
                    let op = token.kind.binary()?;
                    level.reduce(op.priority(), &mut self.formula)?;
                    level.operators.push(op);
                    level.needs_term = true;
                }
            }
        }
        if levels.len() != 1 {
            return None;
        }
        self.formula.root = levels.pop()?.finish(&mut self.formula)?;
        Some(self.formula)
    }

    fn term(&mut self, token: Token) -> Option<Expr> {
        let text = &self.input[token.span.clone()];
        match token.kind {
            Kind::SheetName | Kind::QuotedSheet => self.qualified(token),
            Kind::Number | Kind::Word if self.next_is(Kind::Colon) => {
                self.range(End::parse(text)?, Some(self.local_sheet))
            }
            Kind::Number => {
                let number: f64 = text.parse().ok()?;
                let value = if number.is_finite() {
                    Value::Number(number)
                } else {
                    Value::Error(FormulaError::Number)
                };
                Some(Expr::Literal(value))
            }
            Kind::Text => Some(Expr::Literal(Value::Text(
                text[1..text.len() - 1].replace("\"\"", "\""),
            ))),
            Kind::Word if text.eq_ignore_ascii_case("true") => {
                Some(Expr::Literal(Value::Bool(true)))
            }
            Kind::Word if text.eq_ignore_ascii_case("false") => {
                Some(Expr::Literal(Value::Bool(false)))
            }
            Kind::Word => {
                if let Some(end @ End::Cell(..)) = End::parse(text) {
                    Some(Expr::Reference(end.area(end, Some(self.local_sheet))))
                } else if text.contains('$') {
                    None
                } else {
                    Some(Expr::Literal(Value::Error(FormulaError::Name)))
                }
            }
            _ => None,
        }
    }

    fn qualified(&mut self, token: Token) -> Option<Expr> {
        if self.tokens.next()?.kind != Kind::Bang {
            return None;
        }
        let text = &self.input[token.span.clone()];
        let name = if token.kind == Kind::QuotedSheet {
            text[1..text.len() - 1].replace("''", "'")
        } else {
            text.to_owned()
        }
        .to_lowercase();
        let sheet = (self.resolve)(&name);
        self.formula.names.push((token.span, name));
        let first = self.endpoint()?;
        if self.next_is(Kind::Colon) {
            self.range(first, sheet)
        } else if matches!(first, End::Cell(..)) {
            Some(Expr::Reference(first.area(first, sheet)))
        } else {
            None
        }
    }

    fn endpoint(&mut self) -> Option<End> {
        let token = self.tokens.next()?;
        matches!(token.kind, Kind::Word | Kind::Number).then_some(())?;
        End::parse(&self.input[token.span])
    }

    fn range(&mut self, first: End, sheet: Option<usize>) -> Option<Expr> {
        self.tokens.next(); // ':'
        let last = self.endpoint()?;
        match (first, last) {
            (End::Cell(..), End::Cell(..))
            | (End::Row(..), End::Row(..))
            | (End::Column(..), End::Column(..)) => Some(Expr::Reference(first.area(last, sheet))),
            _ => None,
        }
    }
}

impl Formula {
    fn push(&mut self, expr: Expr) -> Node {
        let node = self.nodes.len();
        self.nodes.push(expr);
        node
    }

    pub(super) fn parse(
        input: &str,
        local_sheet: usize,
        resolve: impl Fn(&str) -> Option<usize>,
    ) -> Self {
        let parsed = tokenize(input).and_then(|tokens| {
            Parser {
                input,
                tokens: tokens.into_iter(),
                local_sheet,
                resolve,
                formula: Self {
                    nodes: Vec::new(),
                    root: 0,
                    names: Vec::new(),
                },
            }
            .parse()
        });
        parsed.unwrap_or_else(|| Self {
            nodes: vec![Expr::Literal(Value::Error(FormulaError::Parse))],
            root: 0,
            names: Vec::new(),
        })
    }
}
