//! What a list paragraph shows before its text: its bullet, or its number in its format.
//! Worked out as a document is read, never kept, so that it follows every edit around it.

use super::model::{NumberingFormat, Paragraph, ParagraphList};

/// The most levels a list has, as Word's.
pub(crate) const LEVELS: u8 = 9;

/// Bullets by level when a paragraph gives none, over again.
const BULLETS: [&str; 3] = ["•", "○", "▪"];

/// Formats by level when a paragraph gives none, over again.
const FORMATS: [NumberingFormat; 3] = [
    NumberingFormat::Decimal,
    NumberingFormat::Lower,
    NumberingFormat::LowerRoman,
];

/// Gives each list paragraph its label. A numbered paragraph counts the numbered paragraphs at
/// its level before it, back to the last paragraph at a lower level or not in a list; one at a
/// level below restarts those above it.
pub(crate) fn label(paragraphs: &mut [Paragraph]) {
    let mut counts = [0_u64; LEVELS as usize];
    for paragraph in paragraphs {
        let Some(list) = &paragraph.list else {
            counts = [0; LEVELS as usize];
            paragraph.label = None;
            continue;
        };
        let level = usize::from(list.level().min(LEVELS - 1));
        for count in &mut counts[level + 1..] {
            *count = 0;
        }
        paragraph.label = Some(match list {
            ParagraphList::Bullet { bullet, .. } => bullet
                .clone()
                .unwrap_or_else(|| BULLETS[level % BULLETS.len()].to_owned()),
            ParagraphList::Number { format, .. } => {
                counts[level] += 1;
                let format = format.unwrap_or(FORMATS[level % FORMATS.len()]);
                numbered(counts[level], format)
            }
        });
    }
}

/// A number in a format: `3.`, `b)`, `(iv)`.
fn numbered(n: u64, format: NumberingFormat) -> String {
    use NumberingFormat as F;
    let (number, before, after) = match format {
        F::Decimal => (n.to_string(), "", "."),
        F::DecimalParen => (n.to_string(), "", ")"),
        F::DecimalParens => (n.to_string(), "(", ")"),
        F::Lower => (letters(n), "", "."),
        F::LowerParen => (letters(n), "", ")"),
        F::LowerParens => (letters(n), "(", ")"),
        F::Upper => (letters(n).to_uppercase(), "", "."),
        F::UpperParen => (letters(n).to_uppercase(), "", ")"),
        F::LowerRoman => (roman(n), "", "."),
        F::LowerRomanParen => (roman(n), "", ")"),
        F::UpperRoman => (roman(n).to_uppercase(), "", "."),
        F::UpperRomanParen => (roman(n).to_uppercase(), "", ")"),
    };
    format!("{before}{number}{after}")
}

/// As Word counts in letters: a to z, then aa, bb, … zz, then aaa.
fn letters(n: u64) -> String {
    let index = (n.max(1) - 1) % 26;
    let times = (n.max(1) - 1) / 26 + 1;
    let letter = char::from(b'a' + u8::try_from(index).unwrap_or(0));
    std::iter::repeat_n(letter, usize::try_from(times).unwrap_or(usize::MAX)).collect()
}

/// In Roman numerals, lower case.
fn roman(mut n: u64) -> String {
    const NUMERALS: [(u64, &str); 13] = [
        (1000, "m"),
        (900, "cm"),
        (500, "d"),
        (400, "cd"),
        (100, "c"),
        (90, "xc"),
        (50, "l"),
        (40, "xl"),
        (10, "x"),
        (9, "ix"),
        (5, "v"),
        (4, "iv"),
        (1, "i"),
    ];
    let mut out = String::new();
    for (value, numeral) in NUMERALS {
        while n >= value {
            out.push_str(numeral);
            n -= value;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_are_written_in_their_format() {
        assert_eq!(numbered(3, NumberingFormat::Decimal), "3.");
        assert_eq!(numbered(2, NumberingFormat::LowerParen), "b)");
        assert_eq!(numbered(4, NumberingFormat::LowerRoman), "iv.");
        assert_eq!(numbered(1994, NumberingFormat::UpperRomanParen), "MCMXCIV)");
        assert_eq!(numbered(27, NumberingFormat::Upper), "AA.");
        assert_eq!(numbered(28, NumberingFormat::LowerParens), "(bb)");
    }
}
