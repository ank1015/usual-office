//! `TEXT`'s number formats: a small formatter of its own for the common Sheets patterns
//! (`0.00`, `#,##0`, `0%`, `0.00E+00`, `$#,##0.00;($#,##0.00)`, `yyyy-mm-dd`, `h:mm AM/PM`,
//! `[h]:mm`, `@`). Kept apart so that it can give way to the engine's number formatter.

use crate::{FormulaError as Code, Value};

use super::super::eval::{Result, number_text, numeric_text};
use super::date::{civil, weekday_index};
use super::math::{Rounding, round_decimal};
use super::whole;

#[derive(Debug, Clone, PartialEq)]
enum Token {
    Literal(String),
    /// `0`, `#` or `?`.
    Digit(char),
    Point,
    Comma,
    Percent,
    /// `E+` or `E-`, then its digit placeholders.
    Exponent(bool),
    Text,
    Date(DatePart),
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum DatePart {
    Year(usize),
    /// Month or minute, decided by what is around it.
    MonthOrMinute(usize),
    Day(usize),
    Hour(usize),
    Second(usize),
    /// A fraction of a second, with this many digits.
    Fraction(usize),
    AmPm(bool),
    Elapsed(char),
}

const MONTHS: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];
const DAYS: [&str; 7] = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
];

/// A value written by a number format pattern.
pub(super) fn format(value: &Value, pattern: &str) -> Result<String> {
    let sections = split_sections(pattern);
    let number = match value {
        Value::Number(n) => Some(*n),
        Value::Bool(b) => return Ok(if *b { "TRUE" } else { "FALSE" }.into()),
        Value::Empty => Some(0.0),
        Value::Text(text) => numeric_text(text).ok(),
        Value::Error(code) => return Err(*code),
    };
    let Some(n) = number else {
        let Value::Text(text) = value else {
            unreachable!("only text is not a number")
        };
        let section = sections
            .get(3)
            .or_else(|| sections.iter().find(|s| tokenize(s).contains(&Token::Text)));
        return Ok(match section {
            Some(section) => tokenize(section)
                .into_iter()
                .map(|token| match token {
                    Token::Text => text.clone(),
                    Token::Literal(s) => s,
                    _ => String::new(),
                })
                .collect(),
            None => text.clone(),
        });
    };
    let (section, n, signed) = if n < 0.0 && sections.len() > 1 {
        (sections[1].as_str(), -n, false)
    } else if n == 0.0 && sections.len() > 2 {
        (sections[2].as_str(), n, false)
    } else {
        (sections[0].as_str(), n, true)
    };
    if section.eq_ignore_ascii_case("general") || section.is_empty() && pattern.is_empty() {
        return Ok(number_text(n));
    }
    let tokens = tokenize(section);
    if tokens.iter().any(|t| matches!(t, Token::Date(_))) {
        return format_date(&tokens, n);
    }
    format_number(&tokens, n, signed)
}

fn split_sections(pattern: &str) -> Vec<String> {
    let mut sections = vec![String::new()];
    let mut quoted = false;
    let mut chars = pattern.chars();
    while let Some(ch) = chars.next() {
        match ch {
            '"' => quoted = !quoted,
            '\\' if !quoted => {
                sections.last_mut().expect("a section").push(ch);
                if let Some(next) = chars.next() {
                    sections.last_mut().expect("a section").push(next);
                }
                continue;
            }
            ';' if !quoted => {
                sections.push(String::new());
                continue;
            }
            _ => {}
        }
        sections.last_mut().expect("a section").push(ch);
    }
    sections
}

fn tokenize(section: &str) -> Vec<Token> {
    let chars: Vec<char> = section.chars().collect();
    let mut tokens = Vec::new();
    let mut i = 0;
    let run = |i: usize, c: char| {
        chars[i..]
            .iter()
            .take_while(|x| x.eq_ignore_ascii_case(&c))
            .count()
    };
    while i < chars.len() {
        let ch = chars[i];
        let lower = ch.to_ascii_lowercase();
        let rest: String = chars[i..].iter().collect();
        let mut len = 1;
        let token = match lower {
            '"' => {
                let end = chars[i + 1..]
                    .iter()
                    .position(|&c| c == '"')
                    .map_or(chars.len(), |p| i + 1 + p);
                len = end + 1 - i;
                Token::Literal(chars[i + 1..end.min(chars.len())].iter().collect())
            }
            '\\' => {
                len = 2;
                Token::Literal(chars.get(i + 1).map(char::to_string).unwrap_or_default())
            }
            '0' | '#' | '?' => Token::Digit(ch),
            '.' if chars.get(i + 1) == Some(&'0') && previous_is_second(&tokens) => {
                len = 1 + run(i + 1, '0');
                Token::Date(DatePart::Fraction(len - 1))
            }
            '.' => Token::Point,
            ',' => Token::Comma,
            '%' => Token::Percent,
            '@' => Token::Text,
            'e' if matches!(chars.get(i + 1), Some('+' | '-')) => {
                len = 2;
                Token::Exponent(chars[i + 1] == '+')
            }
            'y' => {
                len = run(i, 'y');
                Token::Date(DatePart::Year(len))
            }
            'm' => {
                len = run(i, 'm');
                Token::Date(DatePart::MonthOrMinute(len))
            }
            'd' => {
                len = run(i, 'd');
                Token::Date(DatePart::Day(len))
            }
            'h' => {
                len = run(i, 'h');
                Token::Date(DatePart::Hour(len))
            }
            's' => {
                len = run(i, 's');
                Token::Date(DatePart::Second(len))
            }
            '[' if rest.contains(']') => {
                let end = rest.find(']').expect("closing bracket");
                let inner: String = rest[1..end].to_ascii_lowercase();
                len = rest[..=end].chars().count();
                match inner.chars().next() {
                    Some(c @ ('h' | 'm' | 's')) if inner.chars().all(|x| x == c) => {
                        Token::Date(DatePart::Elapsed(c))
                    }
                    // Colours and conditions are not shown in text.
                    _ => Token::Literal(String::new()),
                }
            }
            'a' if rest.len() >= 5 && rest[..5].eq_ignore_ascii_case("am/pm") => {
                len = 5;
                Token::Date(DatePart::AmPm(rest.starts_with('A')))
            }
            'a' if rest.len() >= 3 && rest[..3].eq_ignore_ascii_case("a/p") => {
                len = 3;
                Token::Date(DatePart::AmPm(rest.starts_with('A')))
            }
            '_' => {
                len = 2;
                Token::Literal(" ".into())
            }
            '*' => {
                len = 2;
                Token::Literal(String::new())
            }
            _ => Token::Literal(ch.to_string()),
        };
        tokens.push(token);
        i += len;
    }
    tokens
}

fn previous_is_second(tokens: &[Token]) -> bool {
    matches!(
        tokens.last(),
        Some(Token::Date(DatePart::Second(_) | DatePart::Elapsed('s')))
    )
}

fn format_number(tokens: &[Token], n: f64, signed: bool) -> Result<String> {
    let mut n = n;
    let percents = tokens.iter().filter(|t| **t == Token::Percent).count();
    for _ in 0..percents {
        n *= 100.0;
    }
    let last_digit = tokens.iter().rposition(|t| matches!(t, Token::Digit(_)));
    let first_digit = tokens.iter().position(|t| matches!(t, Token::Digit(_)));
    let (Some(first_digit), Some(last_digit)) = (first_digit, last_digit) else {
        // No digits: the literals alone, with a sign.
        let text = literals(tokens);
        return Ok(if signed && n < 0.0 {
            format!("-{text}")
        } else {
            text
        });
    };
    // Commas right after the last digit placeholder divide by a thousand each.
    let scale = tokens[last_digit + 1..]
        .iter()
        .take_while(|t| **t == Token::Comma)
        .count();
    for _ in 0..scale {
        n /= 1000.0;
    }
    let exponent = tokens.iter().position(|t| matches!(t, Token::Exponent(_)));
    let mantissa_end = exponent.unwrap_or(last_digit + 1);
    let point = tokens[..mantissa_end]
        .iter()
        .position(|t| *t == Token::Point);
    let int_end = point.unwrap_or(mantissa_end);
    let grouping = tokens[first_digit..int_end].contains(&Token::Comma);
    let decimals: Vec<char> = point.map_or_else(Vec::new, |p| {
        tokens[p..mantissa_end]
            .iter()
            .filter_map(|t| match t {
                Token::Digit(d) => Some(*d),
                _ => None,
            })
            .collect()
    });
    let places = f64::from(i32::try_from(decimals.len()).map_err(|_| Code::Value)?);
    let mut exp = 0i32;
    if exponent.is_some() && n != 0.0 {
        let int_digits = tokens[first_digit..int_end]
            .iter()
            .filter(|t| matches!(t, Token::Digit(_)))
            .count()
            .max(1);
        let step = i32::try_from(int_digits).unwrap_or(1);
        exp = n.abs().log10().floor() as i32 - (step - 1);
        n /= 10f64.powi(exp);
        if round_decimal(n, places, Rounding::Half)?.abs() >= 10f64.powi(step) {
            exp += 1;
            n /= 10.0;
        }
    }
    let rounded = round_decimal(n.abs(), places, Rounding::Half)?;
    let fixed = format!("{:.*}", decimals.len(), rounded);
    let (int_text, frac_text) = fixed.split_once('.').unwrap_or((&fixed, ""));
    let int_text = if int_text == "0" { "" } else { int_text };

    let mut out = String::new();
    if signed && n < 0.0 && rounded != 0.0 {
        out.push('-');
    }
    out.push_str(&whole_part(&tokens[..int_end], int_text, grouping));
    if let Some(p) = point {
        out.push('.');
        out.push_str(&decimal_part(
            &tokens[p + 1..mantissa_end],
            frac_text,
            &decimals,
        ));
    }
    match exponent {
        Some(e) => {
            let Token::Exponent(plus) = tokens[e] else {
                unreachable!("exponent")
            };
            let width = tokens[e + 1..]
                .iter()
                .take_while(|t| matches!(t, Token::Digit(_)))
                .count();
            out.push('E');
            if exp < 0 {
                out.push('-');
            } else if plus {
                out.push('+');
            }
            let digits = exp.unsigned_abs().to_string();
            for _ in digits.len()..width {
                out.push('0');
            }
            out.push_str(&digits);
            out.push_str(&literals(&tokens[e + 1 + width..]));
        }
        None => out.push_str(&literals(&tokens[last_digit + 1..])),
    }
    Ok(out)
}

/// The literal text and percent signs of tokens.
fn literals(tokens: &[Token]) -> String {
    tokens
        .iter()
        .map(|t| match t {
            Token::Literal(s) => s.as_str(),
            Token::Percent => "%",
            _ => "",
        })
        .collect()
}

/// The whole part's digits filled into its placeholders from the right: the first takes all
/// that are left, and an unused one shows its fill.
fn whole_part(tokens: &[Token], int_text: &str, grouping: bool) -> String {
    let int_digits = if grouping {
        group(int_text)
    } else {
        int_text.to_owned()
    };
    let mut digits: Vec<char> = int_digits.chars().collect();
    let mut pieces: Vec<String> = tokens
        .iter()
        .map(|t| match t {
            Token::Literal(s) => s.clone(),
            Token::Percent => "%".into(),
            _ => String::new(),
        })
        .collect();
    let placeholders: Vec<(usize, char)> = tokens
        .iter()
        .enumerate()
        .filter_map(|(i, t)| match t {
            Token::Digit(kind) => Some((i, *kind)),
            _ => None,
        })
        .collect();
    for (k, &(i, kind)) in placeholders.iter().enumerate().rev() {
        let unused = || fill(kind).map(String::from).unwrap_or_default();
        pieces[i] = if k == 0 {
            let all: String = digits.drain(..).collect();
            if all.is_empty() { unused() } else { all }
        } else {
            match digits.pop() {
                // A group separator goes with the digit before it.
                Some(',') => {
                    let before = digits.pop().map(String::from).unwrap_or_default();
                    format!("{before},")
                }
                Some(d) => d.to_string(),
                None => unused(),
            }
        };
    }
    pieces.concat()
}

/// The decimals: optional places (`#`, `?`) drop trailing zeros.
fn decimal_part(tokens: &[Token], frac_text: &str, decimals: &[char]) -> String {
    let mut frac: Vec<Option<char>> = frac_text.chars().map(Some).collect();
    let mut k = frac.len();
    while k > 0 && frac[k - 1] == Some('0') && decimals[k - 1] != '0' {
        frac[k - 1] = (decimals[k - 1] == '?').then_some(' ');
        k -= 1;
    }
    let mut frac = frac.into_iter().flatten();
    let mut out = String::new();
    for token in tokens {
        match token {
            Token::Digit(_) => out.extend(frac.next()),
            Token::Literal(s) => out.push_str(s),
            Token::Percent => out.push('%'),
            _ => {}
        }
    }
    out
}

/// What an unused digit placeholder shows.
fn fill(kind: char) -> Option<char> {
    match kind {
        '0' => Some('0'),
        '?' => Some(' '),
        _ => None,
    }
}

fn group(digits: &str) -> String {
    let mut out = String::new();
    for (i, ch) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(ch);
    }
    out
}

fn format_date(tokens: &[Token], serial: f64) -> Result<String> {
    if serial < 0.0 {
        return Err(Code::Number);
    }
    let fraction_digits = tokens
        .iter()
        .find_map(|t| match t {
            Token::Date(DatePart::Fraction(n)) => Some(*n),
            _ => None,
        })
        .unwrap_or(0);
    let unit = 10f64.powi(i32::try_from(fraction_digits).unwrap_or(0));
    // Milliseconds since day 0, rounded to what is shown.
    let total = (serial * 86_400.0 * unit).round() / unit;
    let days = (total / 86_400.0).floor();
    let seconds_of_day = total - days * 86_400.0;
    let (year, month, day) = civil(days);
    let hour = (seconds_of_day / 3600.0).floor();
    let minute = ((seconds_of_day - hour * 3600.0) / 60.0).floor();
    let second = seconds_of_day - hour * 3600.0 - minute * 60.0;
    let month_name = MONTHS[usize::try_from(month).map_or(0, |m| m - 1)];
    let twelve = tokens
        .iter()
        .any(|t| matches!(t, Token::Date(DatePart::AmPm(_))));
    let mut out = String::new();
    for (i, token) in tokens.iter().enumerate() {
        match token {
            Token::Literal(s) => out.push_str(s),
            Token::Point => out.push('.'),
            Token::Comma => out.push(','),
            Token::Percent => out.push('%'),
            Token::Digit(d) => out.push(*d),
            Token::Text | Token::Exponent(_) => {}
            Token::Date(part) => match *part {
                DatePart::Year(n) if n <= 2 => out.push_str(&two(year.rem_euclid(100))),
                DatePart::Year(_) => out.push_str(&year.to_string()),
                DatePart::MonthOrMinute(n) if is_minute(tokens, i) => {
                    out.push_str(&pad(minute, n.min(2)));
                }
                DatePart::MonthOrMinute(1) => out.push_str(&month.to_string()),
                DatePart::MonthOrMinute(2) => out.push_str(&two(i64::from(month))),
                DatePart::MonthOrMinute(3) => out.push_str(&month_name[..3]),
                DatePart::MonthOrMinute(5) => out.push_str(&month_name[..1]),
                DatePart::MonthOrMinute(_) => out.push_str(month_name),
                DatePart::Day(1) => out.push_str(&day.to_string()),
                DatePart::Day(2) => out.push_str(&two(i64::from(day))),
                DatePart::Day(3) => out.push_str(&DAYS[weekday_index(days)][..3]),
                DatePart::Day(_) => out.push_str(DAYS[weekday_index(days)]),
                DatePart::Hour(n) => {
                    let h = if twelve {
                        let h = hour % 12.0;
                        if h == 0.0 { 12.0 } else { h }
                    } else {
                        hour
                    };
                    out.push_str(&pad(h, n.min(2)));
                }
                DatePart::Second(n) => out.push_str(&pad(second.floor(), n.min(2))),
                DatePart::Fraction(n) => {
                    let fraction = second - second.floor();
                    let digits = format!("{fraction:.n$}");
                    out.push_str(digits.trim_start_matches('0'));
                }
                DatePart::AmPm(upper) => {
                    let text = if hour < 12.0 { "AM" } else { "PM" };
                    out.push_str(&if upper {
                        text.to_owned()
                    } else {
                        text.to_lowercase()
                    });
                }
                DatePart::Elapsed('h') => out.push_str(&number_text((total / 3600.0).floor())),
                DatePart::Elapsed('m') => out.push_str(&number_text((total / 60.0).floor())),
                DatePart::Elapsed(_) => out.push_str(&number_text(total.floor())),
            },
        }
    }
    Ok(out)
}

fn pad(n: f64, width: usize) -> String {
    let digits = whole(n).unwrap_or(0).to_string();
    let mut out = "0".repeat(width.saturating_sub(digits.len()));
    out.push_str(&digits);
    out
}

fn two(n: i64) -> String {
    format!("{n:02}")
}

/// Whether an `m` at `i` is minutes: right after hours, or right before seconds.
fn is_minute(tokens: &[Token], i: usize) -> bool {
    let date_part = |t: &Token| match t {
        Token::Date(part) => Some(*part),
        _ => None,
    };
    let before = tokens[..i].iter().rev().find_map(date_part);
    let after = tokens[i + 1..].iter().find_map(date_part);
    matches!(before, Some(DatePart::Hour(_) | DatePart::Elapsed('h')))
        || matches!(after, Some(DatePart::Second(_) | DatePart::Elapsed('s')))
}
