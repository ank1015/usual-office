//! Date and time functions. A date is a serial number of days since 1899-12-30 (day 0), its
//! fraction the time of day, as in Sheets; the calendar is the Gregorian one throughout.

use crate::{FormulaError as Code, Value};

use super::super::eval::{Operand, Result, count, number, numeric_text};
use super::{Call, num};

/// Days from 1970-01-01 to a date in the proleptic Gregorian calendar (Howard Hinnant's).
fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Serial day 0 is 1970-01-01 less this many days.
const UNIX_EPOCH: i64 = 25_569;

/// The serial number of a date.
pub(super) fn serial(year: i64, month: i64, day: i64) -> f64 {
    // Serial numbers are far within f64's exact integers.
    #[allow(clippy::cast_precision_loss)]
    let days = (days_from_civil(year, month, day) + UNIX_EPOCH) as f64;
    days
}

/// The year, month and day of a serial day number.
pub(super) fn civil(serial: f64) -> (i64, u32, u32) {
    let z = serial.floor() as i64 - UNIX_EPOCH + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = u32::try_from(doy - (153 * mp + 2) / 5 + 1).expect("a day of the month");
    let month = u32::try_from(if mp < 10 { mp + 3 } else { mp - 9 }).expect("a month");
    let year = yoe + era * 400 + i64::from(month <= 2);
    (year, month, day)
}

/// The day of the week of a serial day: 0 for Sunday.
pub(super) fn weekday_index(serial: f64) -> usize {
    (serial.floor() as i64 - 1).rem_euclid(7) as usize
}

fn days_in_month(year: i64, month: u32) -> u32 {
    match month {
        4 | 6 | 9 | 11 => 30,
        2 if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) => 29,
        2 => 28,
        _ => 31,
    }
}

/// A date argument: a number, or a text Sheets reads as a date. Before day 0 is `#NUM!`.
fn date_arg(c: &Call, i: usize) -> Result<f64> {
    let n = match c.value(i) {
        Value::Text(text) => numeric_text(&text)?,
        value => number(&value)?,
    };
    if n < 0.0 {
        return Err(Code::Number);
    }
    Ok(n)
}

fn whole_arg(c: &Call, i: usize) -> Result<i64> {
    let n = c.num(i)?.trunc();
    if n.abs() > 1e12 {
        return Err(Code::Number);
    }
    Ok(n as i64)
}

fn date_num(n: f64) -> Result<Operand> {
    if n < 0.0 {
        return Err(Code::Number);
    }
    num(n)
}

pub(super) fn date(c: &mut Call) -> Result<Operand> {
    let mut year = whole_arg(c, 0)?;
    let month = whole_arg(c, 1)?;
    let day = whole_arg(c, 2)?;
    if !(0..10_000).contains(&year) {
        return Err(Code::Number);
    }
    if year < 1900 {
        year += 1900;
    }
    let year = year + (month - 1).div_euclid(12);
    let month = (month - 1).rem_euclid(12) + 1;
    date_num(serial(year, month, 1) + f64::from(i32::try_from(day - 1).map_err(|_| Code::Number)?))
}

pub(super) fn time(c: &mut Call) -> Result<Operand> {
    let total = c.num(0)?.trunc() * 3600.0 + c.num(1)?.trunc() * 60.0 + c.num(2)?.trunc();
    if total < 0.0 {
        return Err(Code::Number);
    }
    num(total.rem_euclid(86_400.0) / 86_400.0)
}

pub(super) fn today(c: &mut Call) -> Result<Operand> {
    num(c.book.now.floor())
}

pub(super) fn now(c: &mut Call) -> Result<Operand> {
    num(c.book.now)
}

pub(super) fn year(c: &mut Call) -> Result<Operand> {
    #[allow(clippy::cast_precision_loss)]
    let year = civil(date_arg(c, 0)?).0 as f64;
    num(year)
}

pub(super) fn month(c: &mut Call) -> Result<Operand> {
    num(f64::from(civil(date_arg(c, 0)?).1))
}

pub(super) fn day(c: &mut Call) -> Result<Operand> {
    num(f64::from(civil(date_arg(c, 0)?).2))
}

/// The seconds into its day of a time, to the nearest second.
fn seconds_of_day(c: &Call) -> Result<f64> {
    let n = date_arg(c, 0)?;
    let seconds = ((n - n.floor()) * 86_400.0).round();
    Ok(if seconds >= 86_400.0 { 0.0 } else { seconds })
}

pub(super) fn hour(c: &mut Call) -> Result<Operand> {
    num((seconds_of_day(c)? / 3600.0).floor())
}

pub(super) fn minute(c: &mut Call) -> Result<Operand> {
    num((seconds_of_day(c)? % 3600.0 / 60.0).floor())
}

pub(super) fn second(c: &mut Call) -> Result<Operand> {
    num(seconds_of_day(c)? % 60.0)
}

pub(super) fn weekday(c: &mut Call) -> Result<Operand> {
    let index = weekday_index(date_arg(c, 0)?);
    let kind = c.num_or(1, 1.0)?.trunc();
    let monday = (index + 6) % 7;
    let n = match kind as i64 {
        1 => index + 1,
        2 => monday + 1,
        3 => monday,
        k @ 11..=17 => {
            let start = usize::try_from((k - 10) % 7).expect("a weekday");
            (index + 7 - start) % 7 + 1
        }
        _ => return Err(Code::Number),
    };
    num(count(n))
}

pub(super) fn weeknum(c: &mut Call) -> Result<Operand> {
    let date = date_arg(c, 0)?.floor();
    let kind = c.num_or(1, 1.0)?.trunc() as i64;
    let (year, _, _) = civil(date);
    if kind == 21 {
        let monday = (weekday_index(date) + 6) % 7;
        let thursday = date - count(monday) + 3.0;
        let first = serial(civil(thursday).0, 1, 1);
        return num(((thursday - first) / 7.0).floor() + 1.0);
    }
    let start = match kind {
        1 | 17 => 0,
        2 | 11 => 1,
        12..=16 => usize::try_from(kind - 10).expect("a weekday"),
        _ => return Err(Code::Number),
    };
    let first = serial(year, 1, 1);
    let offset = (weekday_index(first) + 7 - start) % 7;
    num(((date - first + count(offset)) / 7.0).floor() + 1.0)
}

/// A date moved by whole months, its day kept within the month it lands in.
fn add_months(date: f64, months: i64, end_of_month: bool) -> Result<f64> {
    let (year, month, day) = civil(date);
    let total = year * 12 + i64::from(month) - 1 + months;
    let (year, month) = (total.div_euclid(12), (total.rem_euclid(12) + 1) as u32);
    let last = days_in_month(year, month);
    let day = if end_of_month { last } else { day.min(last) };
    let result = serial(year, i64::from(month), i64::from(day));
    if result < 0.0 {
        return Err(Code::Number);
    }
    Ok(result)
}

pub(super) fn edate(c: &mut Call) -> Result<Operand> {
    let date = date_arg(c, 0)?;
    num(add_months(date, whole_arg(c, 1)?, false)?)
}

pub(super) fn eomonth(c: &mut Call) -> Result<Operand> {
    let date = date_arg(c, 0)?;
    num(add_months(date, whole_arg(c, 1)?, true)?)
}

pub(super) fn datedif(c: &mut Call) -> Result<Operand> {
    let start = date_arg(c, 0)?.floor();
    let end = date_arg(c, 1)?.floor();
    let unit = c.text(2)?.to_ascii_uppercase();
    if start > end {
        return Err(Code::Number);
    }
    let (y1, m1, d1) = civil(start);
    let (y2, m2, d2) = civil(end);
    let mut months = (y2 - y1) * 12 + i64::from(m2) - i64::from(m1);
    if d2 < d1 {
        months -= 1;
    }
    #[allow(clippy::cast_precision_loss)]
    let result = match unit.as_str() {
        "D" => end - start,
        "M" => months as f64,
        "Y" => months.div_euclid(12) as f64,
        "YM" => months.rem_euclid(12) as f64,
        "MD" => {
            if d2 >= d1 {
                f64::from(d2 - d1)
            } else {
                let previous = add_months(end, -1, false)?;
                let (py, pm, _) = civil(previous);
                let anchor = serial(py, i64::from(pm), i64::from(d1));
                end - anchor
            }
        }
        "YD" => {
            let mut shifted = add_months(start, (y2 - y1) * 12, false)?;
            if shifted > end {
                shifted = add_months(start, (y2 - y1 - 1) * 12, false)?;
            }
            end - shifted
        }
        _ => return Err(Code::Number),
    };
    num(result)
}

pub(super) fn days(c: &mut Call) -> Result<Operand> {
    num(date_arg(c, 0)?.floor() - date_arg(c, 1)?.floor())
}

/// The holidays argument: the dates in a range, array or value.
fn holidays(c: &Call, i: usize) -> Result<Vec<f64>> {
    if !c.has(i) {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for value in c.grid(i).values(c.book) {
        let n = match value {
            Value::Text(text) => numeric_text(&text)?,
            value => number(&value)?,
        };
        out.push(n.floor());
    }
    Ok(out)
}

fn is_workday(date: f64) -> bool {
    !matches!(weekday_index(date), 0 | 6)
}

/// Working days from `start` to `end`, both included, `start` not after `end`.
fn working_days(start: f64, end: f64) -> f64 {
    let span = end - start + 1.0;
    let weeks = (span / 7.0).floor();
    let mut n = weeks * 5.0;
    let mut day = start + weeks * 7.0;
    while day <= end {
        if is_workday(day) {
            n += 1.0;
        }
        day += 1.0;
    }
    n
}

pub(super) fn networkdays(c: &mut Call) -> Result<Operand> {
    let start = date_arg(c, 0)?.floor();
    let end = date_arg(c, 1)?.floor();
    let mut holidays = holidays(c, 2)?;
    holidays.sort_by(f64::total_cmp);
    holidays.dedup();
    let (low, high, sign) = if start <= end {
        (start, end, 1.0)
    } else {
        (end, start, -1.0)
    };
    let off = holidays
        .iter()
        .filter(|&&h| h >= low && h <= high && is_workday(h))
        .count();
    num(sign * (working_days(low, high) - count(off)))
}

pub(super) fn workday(c: &mut Call) -> Result<Operand> {
    let mut date = date_arg(c, 0)?.floor();
    let mut left = whole_arg(c, 1)?;
    let holidays = holidays(c, 2)?;
    let step = if left < 0 { -1.0 } else { 1.0 };
    while left != 0 {
        date += step;
        if is_workday(date) && !holidays.contains(&date) {
            left -= step as i64;
        }
    }
    date_num(date)
}

pub(super) fn datevalue(c: &mut Call) -> Result<Operand> {
    let Value::Text(text) = c.value(0) else {
        return Err(Code::Value);
    };
    num(parse_date_time(&text).ok_or(Code::Value)?.floor())
}

pub(super) fn timevalue(c: &mut Call) -> Result<Operand> {
    let Value::Text(text) = c.value(0) else {
        return Err(Code::Value);
    };
    let n = parse_date_time(&text).ok_or(Code::Value)?;
    // To the millisecond: taking the date away leaves rounding error in the last digits.
    num(((n - n.floor()) * 86_400_000.0).round() / 86_400_000.0)
}

const MONTH_NAMES: [&str; 12] = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
];

fn month_named(word: &str) -> Option<i64> {
    let word = word.trim_end_matches('.').to_lowercase();
    if word.len() < 3 {
        return None;
    }
    MONTH_NAMES
        .iter()
        .position(|name| {
            name.starts_with(&word) && (word.len() == 3 || *name == word || word == "sept")
        })
        .and_then(|i| i64::try_from(i + 1).ok())
}

fn year_of(text: &str) -> Option<i64> {
    let n: i64 = text.parse().ok()?;
    match text.len() {
        1 | 2 if n < 30 => Some(2000 + n),
        1 | 2 => Some(1900 + n),
        4 => Some(n),
        _ => None,
    }
}

fn checked_date(year: i64, month: i64, day: i64) -> Option<f64> {
    let valid = (1..=12).contains(&month)
        && day >= 1
        && day <= i64::from(days_in_month(year, u32::try_from(month).ok()?))
        && (1000..10_000).contains(&year);
    valid
        .then(|| serial(year, month, day))
        .filter(|s| *s >= 0.0)
}

fn number_of(text: &str) -> Option<i64> {
    (!text.is_empty() && text.len() <= 4 && text.bytes().all(|b| b.is_ascii_digit()))
        .then(|| text.parse().ok())
        .flatten()
}

/// A date written as `1/2/2020`, `2020-01-02`, `Jan 2, 2020` or `2 January 2020`.
fn parse_date(text: &str) -> Option<f64> {
    for separator in ['/', '-'] {
        let parts: Vec<&str> = text.split(separator).collect();
        if parts.len() == 3 && parts.iter().all(|p| number_of(p).is_some()) {
            return if parts[0].len() == 4 {
                checked_date(
                    number_of(parts[0])?,
                    number_of(parts[1])?,
                    number_of(parts[2])?,
                )
            } else {
                checked_date(
                    year_of(parts[2])?,
                    number_of(parts[0])?,
                    number_of(parts[1])?,
                )
            };
        }
        if separator == '-' && parts.len() == 3 {
            // 2-Jan-2020
            if let (Some(day), Some(month), Some(year)) = (
                number_of(parts[0]),
                month_named(parts[1]),
                year_of(parts[2]),
            ) {
                return checked_date(year, month, day);
            }
        }
    }
    let words: Vec<&str> = text.split([' ', ',']).filter(|w| !w.is_empty()).collect();
    if words.len() == 3 {
        if let (Some(month), Some(day), Some(year)) = (
            month_named(words[0]),
            number_of(words[1]),
            year_of(words[2]),
        ) {
            return checked_date(year, month, day);
        }
        if let (Some(day), Some(month), Some(year)) = (
            number_of(words[0]),
            month_named(words[1]),
            year_of(words[2]),
        ) {
            return checked_date(year, month, day);
        }
    }
    None
}

/// A time written as `13:30`, `1:30 PM`, `13:30:15.5` or `1 PM`, as a fraction of a day (or
/// more, for a duration such as `36:00`).
fn parse_time(text: &str) -> Option<f64> {
    let lower = text.to_ascii_lowercase();
    let (clock, meridiem) = if let Some(rest) = lower.strip_suffix("am") {
        (rest.trim_end(), Some(false))
    } else if let Some(rest) = lower.strip_suffix("pm") {
        (rest.trim_end(), Some(true))
    } else {
        (lower.as_str(), None)
    };
    let parts: Vec<&str> = clock.split(':').collect();
    if parts.len() > 3 || (parts.len() == 1 && meridiem.is_none()) {
        return None;
    }
    let small = |n: i64| i32::try_from(n).ok().map(f64::from);
    let hour = small(number_of(parts[0])?)?;
    let minute = match parts.get(1) {
        Some(p) if p.len() == 2 => small(number_of(p)?)?,
        Some(_) => return None,
        None => 0.0,
    };
    let second: f64 = match parts.get(2) {
        Some(p) => {
            let (whole, fraction) = p.split_once('.').unwrap_or((p, ""));
            if whole.len() != 2 || !fraction.bytes().all(|b| b.is_ascii_digit()) {
                return None;
            }
            format!("{whole}.{fraction}0").parse().ok()?
        }
        None => 0.0,
    };
    if minute >= 60.0 || second >= 60.0 {
        return None;
    }
    let hour = match meridiem {
        Some(pm) => {
            if !(1.0..=12.0).contains(&hour) {
                return None;
            }
            hour % 12.0 + if pm { 12.0 } else { 0.0 }
        }
        None => hour,
    };
    Some((hour * 3600.0 + minute * 60.0 + second) / 86_400.0)
}

/// A date, time, or date and time as Sheets reads one in text, as a serial number.
pub(in crate::formula) fn parse_date_time(text: &str) -> Option<f64> {
    let text = text.trim();
    if text.is_empty() || !text.bytes().any(|b| b.is_ascii_digit()) {
        return None;
    }
    if let Some(date) = parse_date(text) {
        return Some(date);
    }
    if let Some(time) = parse_time(text) {
        return Some(time);
    }
    // A date, then a time after a space or `T`.
    let split = text
        .char_indices()
        .filter(|&(_, c)| c == ' ' || c == 'T')
        .map(|(i, _)| i)
        .find(|&i| parse_date(text[..i].trim_end_matches(',')).is_some())?;
    let date = parse_date(text[..split].trim_end_matches(','))?;
    let time = parse_time(text[split + 1..].trim())?;
    (time < 1.0).then_some(date + time)
}
