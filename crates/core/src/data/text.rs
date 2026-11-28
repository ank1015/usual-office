use serde::{Deserialize, Serialize};

use crate::objects::value_text;
use crate::{CellRef, Error, MAX_COLS, Range, Value, Workbook};

const MAX_WRITES: usize = 100_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum SplitDelimiter {
    Tab,
    Semicolon,
    Comma,
    Space,
    Custom { text: String },
}

impl SplitDelimiter {
    fn separator(&self) -> Result<&str, Error> {
        match self {
            Self::Tab => Ok("\t"),
            Self::Semicolon => Ok(";"),
            Self::Comma => Ok(","),
            Self::Space => Ok(" "),
            Self::Custom { text }
                if !text.is_empty() && text.chars().count() <= 32 && !text.contains('"') =>
            {
                Ok(text)
            }
            Self::Custom { .. } => Err(Error::InvalidData(
                "a custom separator needs 1 to 32 characters without a double quote",
            )),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(deny_unknown_fields)]
pub struct DataWrite {
    pub at: CellRef,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(deny_unknown_fields)]
pub struct SplitTextPreview {
    pub writes: Vec<DataWrite>,
    #[cfg_attr(feature = "tsify", tsify(type = "CellRef | null"))]
    pub conflict: Option<CellRef>,
}

fn split(text: &str, separators: &[&str]) -> Result<Vec<String>, Error> {
    let mut fields = Vec::new();
    let mut field = String::new();
    let mut rest = text;
    let mut quoted = false;
    let mut closed = false;
    while let Some(ch) = rest.chars().next() {
        let after = &rest[ch.len_utf8()..];
        if quoted {
            if ch == '"' {
                if let Some(unescaped) = after.strip_prefix('"') {
                    field.push('"');
                    rest = unescaped;
                    continue;
                }
                quoted = false;
                closed = true;
            } else {
                field.push(ch);
            }
        } else if let Some(next) = separators.iter().find_map(|&s| rest.strip_prefix(s)) {
            fields.push(std::mem::take(&mut field));
            if fields.len() >= MAX_COLS as usize {
                return Err(Error::Bounds(
                    "split text would exceed the worksheet's width",
                ));
            }
            closed = false;
            rest = next;
            continue;
        } else if closed {
            return Err(Error::InvalidData("a quoted field must end at a delimiter"));
        } else if ch == '"' && field.is_empty() {
            quoted = true;
        } else {
            field.push(ch);
        }
        rest = after;
    }
    if quoted {
        return Err(Error::InvalidData("a quoted field has no closing quote"));
    }
    fields.push(field);
    Ok(fields)
}

impl Workbook {
    /// The cell writes and first occupied destination for Split Text to Columns.
    ///
    /// # Errors
    /// Returns an error for an invalid request or output past the worksheet limits.
    pub fn split_text_preview(
        &self,
        sheet: &str,
        source: Range,
        delimiters: &[SplitDelimiter],
    ) -> Result<SplitTextPreview, Error> {
        source.check()?;
        let index = self.sheet_index(sheet)?;
        let data = &self.sheets[index];
        if source.start_col != source.end_col || !data.bounds().contains(source) {
            return Err(Error::InvalidData(
                "select part of one existing source column",
            ));
        }
        if delimiters.is_empty() || delimiters.len() > 5 {
            return Err(Error::InvalidData("select one to five separators"));
        }
        let mut separators = delimiters
            .iter()
            .map(SplitDelimiter::separator)
            .collect::<Result<Vec<_>, _>>()?;
        separators.sort_unstable_by_key(|s| std::cmp::Reverse(s.len()));
        let mut conflict = None;
        let mut writes = Vec::new();
        for row in source.start_row..=source.end_row {
            let at = CellRef {
                row,
                col: source.start_col,
            };
            let value = self.data_value(index, at);
            if matches!(value, Value::Empty | Value::Error(_)) {
                continue;
            }
            let text = value_text(&value);
            if text.is_empty() {
                continue;
            }
            let parts = split(&text, &separators)?;
            if source.start_col as usize + parts.len() > MAX_COLS as usize {
                return Err(Error::Bounds(
                    "split text would exceed the worksheet's width",
                ));
            }
            if writes.len() + parts.len() > MAX_WRITES {
                return Err(Error::Bounds("split text can write up to 100,000 cells"));
            }
            for (offset, text) in parts.into_iter().enumerate() {
                let at = CellRef {
                    row,
                    col: source.start_col + offset as u32,
                };
                if offset != 0
                    && conflict.is_none()
                    && (data.cells.contains_key(&at)
                        || self
                            .formulas
                            .spilled(crate::formula::Place { sheet: index, at })
                            .is_some())
                {
                    conflict = Some(at);
                }
                writes.push(DataWrite { at, text });
            }
        }
        Ok(SplitTextPreview { writes, conflict })
    }
}
