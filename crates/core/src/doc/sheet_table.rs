//! A linked range stores its address. Drawing, conversion and Word export share one snapshot.
use super::{Doc, DocBlock, DocCell, DocRow, DocTable, Marks, Paragraph, ParagraphAlign, Run};
use crate::objects::moves::moved_or_gone;
use crate::sheet::Sheet;
use crate::structure::Move;
use crate::{
    BorderEdge, BorderLines, CellFormat, CellRef, Change, Error, HorizontalAlign, Range, SheetKind,
    Value, Workbook,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SheetTable {
    pub id: String,
    #[serde(rename = "ref")]
    pub reference: String,
    pub formatting: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style: Option<String>,
}

#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub struct SheetTableChanges {
    #[serde(rename = "ref", default, skip_serializing_if = "Option::is_none")]
    pub reference: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub formatting: Option<bool>,
    #[serde(default, skip_serializing_if = "Change::is_keep")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub style: Change<String>,
}

impl SheetTableChanges {
    pub(super) fn apply(self, t: &mut SheetTable) {
        if let Some(r) = self.reference {
            t.reference = r;
        }
        if let Some(f) = self.formatting {
            t.formatting = f;
        }
        self.style.apply_to(&mut t.style);
    }
    pub(super) fn undoing(&self, t: &SheetTable) -> Self {
        Self {
            reference: self.reference.as_ref().map(|_| t.reference.clone()),
            formatting: self.formatting.map(|_| t.formatting),
            style: if self.style.is_keep() {
                Change::Keep
            } else {
                t.style.clone().map_or(Change::Clear, Change::Set)
            },
        }
    }
}

fn address(reference: &str) -> Result<(String, Range), Error> {
    let (name, cells) = super::page::qualified(reference)?;
    let range = crate::parse_range(cells)?;
    let count = u64::from(range.end_row - range.start_row + 1)
        * u64::from(range.end_col - range.start_col + 1);
    if count > crate::MAX_READ_CELLS {
        return Err(Error::Bounds(
            "a sheet table can show at most 100,000 cells",
        ));
    }
    Ok((name, range))
}

impl SheetTable {
    pub(super) fn validate(&self) -> Result<(), Error> {
        if self.reference != "#REF!" {
            address(&self.reference)?;
        }
        if self
            .style
            .as_ref()
            .is_some_and(|s| !super::table::STYLES.iter().any(|v| v.0 == s))
        {
            return Err(Error::InvalidDoc("unknown sheet table style".into()));
        }
        Ok(())
    }
}

impl Doc {
    pub(crate) fn has_sheet_tables(&self) -> bool {
        self.blocks
            .iter()
            .any(|b| matches!(b, DocBlock::SheetTable(_)))
    }
}

#[derive(Clone, Copy)]
pub(crate) enum SourceChange<'a> {
    Move(Move),
    Rename(&'a str),
    Remove,
}

pub(crate) fn follow(reference: &mut String, id: &str, old: &str, change: SourceChange) {
    let Ok((name, range)) = address(reference) else {
        return;
    };
    if name != id && name.to_lowercase() != old.to_lowercase() {
        return;
    }
    let Some((qualifier, cells)) = reference.rsplit_once('!') else {
        return;
    };
    let new_ref = match change {
        SourceChange::Rename(_) if name == id => return,
        SourceChange::Rename(new) => {
            let qualifier = if new.chars().all(|c| c.is_alphanumeric() || c == '_') {
                new.to_owned()
            } else {
                format!("'{}'", new.replace('\'', "''"))
            };
            format!("{qualifier}!{cells}")
        }
        SourceChange::Move(m) => match moved_or_gone(m, range) {
            Some(r) if r == range => return,
            Some(r) => {
                let moved = format!("{qualifier}!{}", crate::range_a1(r));
                if address(&moved).is_ok() {
                    moved
                } else {
                    "#REF!".into()
                }
            }
            None => "#REF!".into(),
        },
        SourceChange::Remove => "#REF!".into(),
    };
    *reference = new_ref;
}

pub(crate) fn references_mut(op: &mut crate::Op, mut visit: impl FnMut(&mut String)) {
    let blocks: &mut [DocBlock] = match op {
        crate::Op::SetSheetTable { settings, .. } => {
            if let Some(r) = &mut settings.reference {
                visit(r);
            }
            return;
        }
        crate::Op::InsertParagraphs { paragraphs, .. } => paragraphs,
        crate::Op::SetDoc {
            paragraphs:
                super::DocBody::Blocks { blocks } | super::DocBody::Paragraphs { paragraphs: blocks },
            ..
        } => blocks,
        crate::Op::ConvertSheetTable { block, .. } => std::slice::from_mut(block),
        _ => return,
    };
    for block in blocks {
        if let DocBlock::SheetTable(t) = block {
            visit(&mut t.reference);
        }
    }
}

impl Workbook {
    /// Resolves the source of a linked table, also used by the picker and Edit in Sheet.
    ///
    /// # Errors
    /// When the address is invalid, too large, or its qualifier does not name a grid.
    pub fn doc_sheet_range(&self, reference: &str) -> Result<crate::DataRange, Error> {
        let (name, range) = address(reference)?;
        let sheet = self.find_sheet(&name)?;
        if self.sheet(&sheet)?.kind != SheetKind::Sheet {
            return Err(Error::NotAGrid(name));
        }
        Ok(crate::DataRange { sheet, range })
    }

    pub(crate) fn check_sheet_table_sources(&self, op: &crate::Op) -> Result<(), Error> {
        let check = |r: &str| {
            if r == "#REF!" {
                Ok(())
            } else {
                self.doc_sheet_range(r).map(drop)
            }
        };
        match op {
            crate::Op::SetSheetTable { settings, .. } => {
                if let Some(r) = &settings.reference {
                    check(r)?;
                }
            }
            crate::Op::InsertParagraphs { paragraphs, .. } => {
                for block in paragraphs {
                    if let DocBlock::SheetTable(t) = block {
                        check(&t.reference)?;
                    }
                }
            }
            _ => (),
        }
        Ok(())
    }

    pub(crate) fn move_sheet_tables(&mut self, index: usize, change: SourceChange) {
        let source = &self.sheets[index];
        let (name, id) = (source.name.clone(), source.id.clone());
        for doc in self.sheets.iter_mut().filter_map(|s| s.doc.as_mut()) {
            for b in &mut doc.blocks {
                if let DocBlock::SheetTable(t) = b {
                    follow(&mut t.reference, &id, &name, change);
                }
            }
        }
    }

    /// Resolves a live document block as an editable table of current sheet displays.
    ///
    /// # Errors
    /// When the document or block does not exist.
    pub fn doc_sheet_table(&self, sheet: &str, id: &str) -> Result<DocTable, Error> {
        let doc = self.doc_of(sheet)?;
        let (position, link) = doc
            .blocks
            .iter()
            .enumerate()
            .find_map(|(i, b)| match b {
                DocBlock::SheetTable(t) if t.id == id => Some((i, t)),
                _ => None,
            })
            .ok_or_else(|| Error::InvalidDoc(format!("no sheet table {id:?}")))?;
        let source = self
            .doc_sheet_range(&link.reference)
            .ok()
            .and_then(|source| Some((self.sheet(&source.sheet).ok()?, source.range)));
        let (data, range) = source.map_or((None, Range::from_size(1, 1)), |(s, r)| (Some(s), r));
        let prefix = cell_prefix(doc, position);
        let formatted = data.filter(|_| link.formatting);
        let columns = column_widths(doc, range, formatted);
        let mut effects = BTreeMap::new();
        if let Some(s) = formatted {
            for effect in self.conditional_formats(&s.id, range)? {
                effects.insert(
                    CellRef {
                        row: effect.row,
                        col: effect.col,
                    },
                    effect.format,
                );
            }
        }
        let mut rows = Vec::new();
        for row in range.start_row..=range.end_row {
            let mut cells = Vec::new();
            for col in range.start_col..=range.end_col {
                let at = CellRef { row, col };
                let view = data
                    .map(|s| self.cell(&s.id, row, col))
                    .transpose()?
                    .flatten();
                let mut format = formatted
                    .and_then(|s| s.formats.get(at))
                    .cloned()
                    .unwrap_or_default();
                if let Some(patch) = effects.get(&at) {
                    format = patch.patched(&format).unwrap_or_default();
                }
                if link.formatting
                    && let Some(v) = &view
                {
                    if v.color.is_some() {
                        format.text_color.clone_from(&v.color);
                    }
                    if format.horizontal_align.is_none() && matches!(v.value, Value::Number(_)) {
                        format.horizontal_align = Some(HorizontalAlign::Right);
                    }
                }
                let text = view
                    .as_ref()
                    .map_or(if data.is_none() { "#REF!" } else { "" }, |v| {
                        v.display.as_str()
                    });
                cells.push(cell(
                    &format,
                    text,
                    &prefix,
                    at,
                    formatted.and_then(|s| borders(s, at)),
                ));
            }
            rows.push(DocRow {
                id: format!("{prefix}r{row}"),
                header: None,
                height: None,
                cells,
            });
        }
        Ok(DocTable {
            id: id.into(),
            columns,
            rows,
            style: if link.formatting {
                Some("Plain Table 1".into())
            } else {
                link.style.clone()
            },
            align: None,
            indent: None,
        })
    }
}

// Derived IDs can become real on conversion, including in a document imported with arbitrary IDs.
fn cell_prefix(doc: &Doc, position: usize) -> String {
    let ids = doc.ids();
    for salt in 0.. {
        let prefix = format!("st-{position}-{salt}:");
        if !ids.iter().any(|id| id.starts_with(&prefix)) {
            return prefix;
        }
    }
    unreachable!()
}
fn column_widths(doc: &Doc, range: Range, formatted: Option<&Sheet>) -> Vec<f64> {
    let mut columns: Vec<_> = (range.start_col..=range.end_col)
        .map(|col| {
            formatted
                .and_then(|s| s.columns.visible_pixels(col, 64))
                .unwrap_or(64.0)
        })
        .collect();
    let scale = (doc.page.width - doc.page.margins.left - doc.page.margins.right)
        / columns.iter().sum::<f64>();
    for width in &mut columns {
        *width *= scale;
    }
    columns
}

fn cell(
    f: &CellFormat,
    text: &str,
    prefix: &str,
    at: CellRef,
    borders: Option<BorderLines>,
) -> DocCell {
    let id = format!("{prefix}c{}-{}", at.row, at.col);
    let marks = Marks {
        bold: f.bold,
        italic: f.italic,
        underline: f.underline,
        strike: f.strikethrough,
        color: f.text_color.clone(),
        font: f.font_family.clone(),
        size: f.font_size,
        ..Marks::default()
    };
    let paragraphs = text
        .replace("\r\n", "\n")
        .replace('\r', "\n")
        .split('\n')
        .enumerate()
        .map(|(i, line)| {
            let mut p = Paragraph::new(format!("{id}-{i}"), "Normal".into());
            p.align = f.horizontal_align.map(|align| match align {
                HorizontalAlign::Left => ParagraphAlign::Left,
                HorizontalAlign::Center => ParagraphAlign::Center,
                HorizontalAlign::Right => ParagraphAlign::Right,
            });
            if !line.is_empty() {
                p.runs.push(Run {
                    text: line.replace('\t', " "),
                    marks: marks.clone(),
                });
                super::blocks::upgrade_literal_runs(&mut p);
            }
            p
        })
        .collect();
    DocCell {
        id,
        paragraphs,
        shading: f.fill_color.clone(),
        v_align: f.vertical_align,
        borders,
        ..DocCell::default()
    }
}

fn borders(s: &Sheet, at: CellRef) -> Option<BorderLines> {
    let edges = |horizontal: bool| {
        (0..=1)
            .filter_map(|i| {
                let (row, col) = if horizontal { (i, 0) } else { (0, i) };
                let regions = if horizontal {
                    &s.horizontal
                } else {
                    &s.vertical
                };
                Some(BorderEdge {
                    row,
                    col,
                    border: regions
                        .get(CellRef {
                            row: at.row + row,
                            col: at.col + col,
                        })?
                        .clone(),
                })
            })
            .collect::<Vec<_>>()
    };
    let lines = BorderLines {
        horizontal: edges(true),
        vertical: edges(false),
    };
    (!lines.horizontal.is_empty() || !lines.vertical.is_empty()).then_some(lines)
}
