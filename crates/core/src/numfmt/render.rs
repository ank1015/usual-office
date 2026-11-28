//! A value written out by a pattern's section.

use super::date::{MONTHS, Moment, WEEKDAYS, moment};
use super::digits::{Digits, general};
use super::pattern::{DatePart, Pattern, Placeholder, Section, Token, Unit};

/// What a number shows by a pattern: its text and colour. `None` when the pattern cannot show
/// it (a date out of the calendar's years), for the automatic format to show instead.
pub(crate) fn number(pattern: &Pattern, n: f64) -> Option<(String, Option<&'static str>)> {
    let (section, minus) = pick(pattern, n)?;
    let text = if section.is_date() {
        // One section for all: dates before day 0 and negative durations keep their sign.
        date(section, if minus { n } else { n.abs() })?
    } else if section.tokens.contains(&Token::General) {
        let mut out = String::new();
        for token in &section.tokens {
            match token {
                Token::General => out.push_str(&general(if minus { n } else { n.abs() })),
                other => out.push_str(&literal(other)),
            }
        }
        out
    } else {
        let body = digits(section, n.abs());
        if minus && n < 0.0 {
            format!("-{body}")
        } else {
            body
        }
    };
    Some((text, section.color))
}

/// The text section: the fourth, or the last when it holds `@` and no digits.
fn text_section(pattern: &Pattern) -> Option<usize> {
    let last = pattern.sections.len() - 1;
    let section = &pattern.sections[last];
    (last == 3 || (section.has_text() && !section.has_digits() && !section.is_date()))
        .then_some(last)
}

/// The section a number is shown by, and whether it is given a minus sign.
fn pick(pattern: &Pattern, n: f64) -> Option<(&Section, bool)> {
    let text = text_section(pattern);
    let numeric: Vec<&Section> = pattern
        .sections
        .iter()
        .enumerate()
        .filter(|&(i, _)| Some(i) != text)
        .map(|(_, s)| s)
        .collect();
    if numeric.is_empty() {
        return None;
    }
    if numeric.iter().any(|s| s.condition.is_some()) {
        for section in numeric.iter().take(2) {
            if let Some((comparison, limit)) = section.condition
                && comparison.holds(n, limit)
            {
                return Some((section, n < 0.0));
            }
        }
        let rest = numeric.iter().find(|s| s.condition.is_none())?;
        return Some((rest, n < 0.0));
    }
    Some(match numeric.len() {
        1 => (numeric[0], n < 0.0),
        2 if n < 0.0 => (numeric[1], false),
        2 => (numeric[0], false),
        _ if n < 0.0 => (numeric[1], false),
        _ if n == 0.0 => (numeric[2], false),
        _ => (numeric[0], false),
    })
}

/// Text by the text section; as it is without one.
pub(crate) fn text(pattern: &Pattern, value: &str) -> (String, Option<&'static str>) {
    let Some(i) = text_section(pattern) else {
        return (value.to_owned(), None);
    };
    let section = &pattern.sections[i];
    let mut out = String::new();
    for token in &section.tokens {
        match token {
            Token::Text => out.push_str(value),
            Token::Literal(s) => out.push_str(s),
            Token::Fill(c) => out.push(*c),
            _ => (),
        }
    }
    (out, section.color)
}

/// The parts of a section of digits.
struct Layout {
    /// Where the decimal point and the exponent are, among the tokens.
    point: Option<usize>,
    exponent: Option<usize>,
    thousands: bool,
    /// Commas that divide by 1,000 each, and which tokens they are.
    scaling: Vec<usize>,
    separators: Vec<usize>,
}

fn layout(tokens: &[Token]) -> Layout {
    let exponent = tokens.iter().position(|t| matches!(t, Token::Exponent(_)));
    let point = tokens
        .iter()
        .take(exponent.unwrap_or(tokens.len()))
        .position(|t| *t == Token::Point);
    let is_digit = |t: &Token| matches!(t, Token::Digit(_));
    let int_end = point.or(exponent).unwrap_or(tokens.len());
    let number_end = exponent.unwrap_or(tokens.len());
    let last_digit = tokens[..number_end].iter().rposition(is_digit);
    let mut scaling = Vec::new();
    let mut separators = Vec::new();
    for (i, token) in tokens.iter().enumerate() {
        if *token != Token::Comma {
            continue;
        }
        let digit_before = tokens[..i].iter().any(is_digit);
        let digit_after_in_int = i < int_end && tokens[i + 1..int_end].iter().any(is_digit);
        if digit_before && digit_after_in_int {
            separators.push(i);
        } else if last_digit
            .is_some_and(|last| i > last && tokens[last + 1..i].iter().all(|t| *t == Token::Comma))
        {
            scaling.push(i);
        }
    }
    Layout {
        point,
        exponent,
        thousands: !separators.is_empty(),
        scaling,
        separators,
    }
}

fn digits(section: &Section, n: f64) -> String {
    let tokens = &section.tokens;
    let layout = layout(tokens);
    let percents = tokens.iter().filter(|t| **t == Token::Percent).count();
    let mut n = n;
    for _ in 0..percents {
        n *= 100.0;
    }
    for _ in &layout.scaling {
        n /= 1000.0;
    }
    let int_end = layout.point.or(layout.exponent).unwrap_or(tokens.len());
    let frac_end = layout.exponent.unwrap_or(tokens.len());
    let placeholders = |range: std::ops::Range<usize>| -> Vec<Placeholder> {
        tokens[range]
            .iter()
            .filter_map(|t| match t {
                Token::Digit(p) => Some(*p),
                _ => None,
            })
            .collect()
    };
    let int_places = placeholders(0..int_end);
    let frac_places = match layout.point {
        Some(p) => placeholders(p + 1..frac_end),
        None => Vec::new(),
    };
    let value = Digits::new(n);
    let (whole, fraction, exponent) = if layout.exponent.is_some() {
        let (w, f, e) = scientific(&value, &int_places, frac_places.len());
        (w, f, Some(e))
    } else {
        let (w, f) = value.fixed(frac_places.len());
        (w, f, None)
    };
    let mut out = whole_part(
        &tokens[..int_end],
        &whole,
        layout.thousands,
        &layout.separators,
        &layout.scaling,
    );
    if let Some(p) = layout.point {
        out.push('.');
        out.push_str(&fraction_part(&tokens[p + 1..frac_end], &fraction));
    }
    if let (Some(e), Some(exp)) = (layout.exponent, exponent) {
        let Token::Exponent(plus) = tokens[e] else {
            unreachable!("the exponent is an exponent token")
        };
        out.push('E');
        if exp < 0 {
            out.push('-');
        } else if plus {
            out.push('+');
        }
        let exp_digits = exp.unsigned_abs().to_string();
        out.push_str(&whole_part(&tokens[e + 1..], &exp_digits, false, &[], &[]));
    }
    out
}

/// The mantissa's whole and fraction digits, and the exponent.
fn scientific(
    value: &Digits,
    int_places: &[Placeholder],
    decimals: usize,
) -> (String, String, i32) {
    let k = i32::try_from(int_places.len().max(1)).unwrap_or(1);
    let engineering = k > 1 && int_places.first() == Some(&Placeholder::Hash);
    let fixed_digits = i32::try_from(
        int_places
            .iter()
            .filter(|p| **p != Placeholder::Hash)
            .count()
            .max(1),
    )
    .unwrap_or(1);
    if value.is_zero() {
        let (w, f) = value.fixed(decimals);
        return (w, f, 0);
    }
    let first = value.exponent();
    let mut exp = if engineering {
        first.div_euclid(k) * k
    } else {
        first - (fixed_digits - 1)
    };
    let (mut w, mut f) = value.shifted(-exp).fixed(decimals);
    let allowed = if engineering { k } else { fixed_digits };
    if i32::try_from(w.len()).unwrap_or(i32::MAX) > allowed {
        exp += if engineering { k } else { 1 };
        (w, f) = value.shifted(-exp).fixed(decimals);
    }
    (w, f, exp)
}

/// The whole part: its digits put in the placeholders from the right, the leftmost taking all
/// that remain, with thousands separators, and the text between them.
fn whole_part(
    tokens: &[Token],
    whole: &str,
    thousands: bool,
    separators: &[usize],
    scaling: &[usize],
) -> String {
    let digits: Vec<char> = whole.chars().collect();
    let first_place = tokens.iter().position(|t| matches!(t, Token::Digit(_)));
    let mut remaining = digits.len();
    let mut position = 0_usize;
    let mut reversed: Vec<char> = Vec::new();
    let mut push = |c: char, reversed: &mut Vec<char>| {
        if thousands && position > 0 && position.is_multiple_of(3) {
            reversed.push(if c == ' ' { ' ' } else { ',' });
        }
        reversed.push(c);
        position += 1;
    };
    for (i, token) in tokens.iter().enumerate().rev() {
        match token {
            Token::Digit(place) => {
                let take = if Some(i) == first_place {
                    remaining
                } else {
                    remaining.min(1)
                };
                for _ in 0..take {
                    remaining -= 1;
                    push(digits[remaining], &mut reversed);
                }
                if take == 0 {
                    match place {
                        Placeholder::Zero => push('0', &mut reversed),
                        Placeholder::Space => push(' ', &mut reversed),
                        Placeholder::Hash => (),
                    }
                }
            }
            Token::Comma if separators.contains(&i) || scaling.contains(&i) => (),
            other => reversed.extend(literal(other).chars().rev()),
        }
    }
    reversed.iter().rev().collect()
}

/// The fraction part: digits from the left, trailing zeros dropped for `#` and spaced for `?`.
fn fraction_part(tokens: &[Token], fraction: &str) -> String {
    let digits: Vec<char> = fraction.chars().collect();
    let mut out = String::new();
    let mut k = 0;
    for token in tokens {
        match token {
            Token::Digit(place) => {
                let d = digits.get(k).copied().unwrap_or('0');
                let trailing = digits[k.min(digits.len())..].iter().all(|&c| c == '0');
                k += 1;
                match (place, trailing) {
                    (_, false) | (Placeholder::Zero, true) => out.push(d),
                    (Placeholder::Space, true) => out.push(' '),
                    (Placeholder::Hash, true) => (),
                }
            }
            Token::Comma => (),
            other => out.push_str(&literal(other)),
        }
    }
    out
}

fn literal(token: &Token) -> String {
    match token {
        Token::Literal(s) => s.clone(),
        Token::Fill(c) => c.to_string(),
        Token::Percent => "%".into(),
        Token::Comma => ",".into(),
        Token::Point => ".".into(),
        _ => String::new(),
    }
}

fn date(section: &Section, serial: f64) -> Option<String> {
    let places = section.second_places();
    let m: Moment = moment(serial, places)?;
    let twelve = section
        .tokens
        .iter()
        .any(|t| matches!(t, Token::Date(DatePart::AmPm { .. })));
    let elapsed = section
        .tokens
        .iter()
        .any(|t| matches!(t, Token::Date(DatePart::Elapsed(..))));
    let mut out = String::new();
    if elapsed && m.negative {
        out.push('-');
    }
    for token in &section.tokens {
        let Token::Date(part) = token else {
            out.push_str(&match token {
                Token::General => general(serial),
                other => literal(other),
            });
            continue;
        };
        match *part {
            DatePart::Year(2) => out.push_str(&pad(i64::from(m.year.rem_euclid(100)), 2)),
            DatePart::Year(_) => out.push_str(&pad(i64::from(m.year), 4)),
            DatePart::Month(n) => {
                let name = MONTHS[usize::try_from(m.month - 1).unwrap_or(0)];
                match n {
                    1 | 2 => out.push_str(&pad(i64::from(m.month), n)),
                    3 => out.push_str(&name[..3]),
                    4 => out.push_str(name),
                    _ => out.push_str(&name[..1]),
                }
            }
            DatePart::Day(n) => {
                let name = WEEKDAYS[usize::try_from(m.weekday).unwrap_or(0)];
                match n {
                    1 | 2 => out.push_str(&pad(i64::from(m.day), n)),
                    3 => out.push_str(&name[..3]),
                    _ => out.push_str(name),
                }
            }
            DatePart::Hour(n) => {
                let hour = if elapsed {
                    m.total_hours % 24
                } else if twelve {
                    (m.hour + 11) % 12 + 1
                } else {
                    m.hour
                };
                out.push_str(&pad(hour, n));
            }
            // With elapsed time, minutes and seconds are the duration's, even when negative.
            DatePart::Minute(n) if elapsed => out.push_str(&pad(m.total_minutes % 60, n)),
            DatePart::Second(n) if elapsed => out.push_str(&pad(m.total_seconds % 60, n)),
            DatePart::Minute(n) => out.push_str(&pad(m.minute, n)),
            DatePart::Second(n) => out.push_str(&pad(m.second, n)),
            DatePart::MonthOrMinute(_) => (),
            DatePart::Elapsed(unit, n) => out.push_str(&pad(
                match unit {
                    Unit::Hours => m.total_hours,
                    Unit::Minutes => m.total_minutes,
                    Unit::Seconds => m.total_seconds,
                },
                n,
            )),
            DatePart::Fraction(n) => {
                let sub = if elapsed { m.elapsed_sub } else { m.sub };
                let all = pad(sub, u8::try_from(places).unwrap_or(3));
                out.push('.');
                out.push_str(&all[..usize::from(n).min(all.len())]);
            }
            DatePart::AmPm { full, lower } => {
                let pm = m.hour >= 12;
                let word = match (full, pm) {
                    (true, false) => "AM",
                    (true, true) => "PM",
                    (false, false) => "A",
                    (false, true) => "P",
                };
                if lower {
                    out.push_str(&word.to_ascii_lowercase());
                } else {
                    out.push_str(word);
                }
            }
        }
    }
    Some(out)
}

fn pad(n: i64, width: u8) -> String {
    format!("{n:0width$}", width = usize::from(width))
}
