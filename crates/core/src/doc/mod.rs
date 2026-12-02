//! A document: a tab of the workbook that is paragraphs of runs of text, laid out on pages
//! (decision 0029, `spec/docs/engine.md`).
//!
//! A place in a document is a paragraph's ID and an offset in its text, counted in UTF-16 code
//! units. Each edit is an operation on a paragraph, reversed by the edits that put back exactly
//! what it changed (`inverse`), not by the document put back whole: undoing it then changes
//! only that, whatever else changed in the document since.

mod docx;
mod label;
mod model;
pub(crate) mod styles;
pub(crate) mod text;

use std::collections::BTreeSet;

use crate::{Error, Op, SheetKind, Workbook};

pub use docx::{DocxLeftOut, DocxRead, doc_from_docx};
pub use model::{
    Doc, DocMargins, DocPage, DocStyle, LETTER, MarkChanges, Marks, NumberingFormat, Paragraph,
    ParagraphAlign, ParagraphChanges, ParagraphList, Run, TextScript,
};

/// The ID of a new document's one paragraph.
const FIRST_PARAGRAPH: &str = "p1";

/// The largest font size, in points, as Word's.
const MAX_FONT_SIZE: f64 = 1638.0;

impl Default for Doc {
    /// A new document: one empty paragraph of the `Normal` style, on Letter with 1 inch margins.
    fn default() -> Self {
        Self {
            page: LETTER,
            paragraphs: vec![Paragraph::new(
                FIRST_PARAGRAPH.to_owned(),
                styles::NORMAL.to_owned(),
            )],
        }
    }
}

/// The document an operation on one names, when it is one.
pub(crate) fn sheet_of(op: &Op) -> Option<&str> {
    match op {
        Op::InsertText { sheet, .. }
        | Op::DeleteText { sheet, .. }
        | Op::FormatText { sheet, .. }
        | Op::SplitParagraph { sheet, .. }
        | Op::JoinParagraphs { sheet, .. }
        | Op::SetParagraph { sheet, .. }
        | Op::InsertParagraphs { sheet, .. }
        | Op::RemoveParagraphs { sheet, .. }
        | Op::SetDoc { sheet, .. } => Some(sheet),
        _ => None,
    }
}

/// Every style a document has, as Word's built-in ones.
pub fn doc_styles() -> Vec<DocStyle> {
    styles::all()
}

impl Workbook {
    /// A document's content: its page, and its paragraphs, each list paragraph with its label.
    ///
    /// # Errors
    ///
    /// [`Error::UnknownSheet`] when no tab has the ID, [`Error::NotADoc`] when it is not a
    /// document.
    pub fn doc(&self, sheet: &str) -> Result<Doc, Error> {
        let mut doc = self.doc_of(sheet)?.clone();
        label::label(&mut doc.paragraphs);
        Ok(doc)
    }

    /// Every style a document has (DOCS-MODEL-003).
    pub fn doc_styles(&self) -> Vec<DocStyle> {
        doc_styles()
    }

    pub(crate) fn doc_of(&self, sheet: &str) -> Result<&Doc, Error> {
        let tab = self.sheet(sheet)?;
        tab.doc
            .as_ref()
            .ok_or_else(|| Error::NotADoc(tab.name.clone()))
    }

    fn doc_mut(&mut self, sheet: &str) -> Result<&mut Doc, Error> {
        let tab = self.sheet_mut(sheet)?;
        if tab.kind != SheetKind::Doc {
            return Err(Error::NotADoc(tab.name.clone()));
        }
        Ok(tab.doc.get_or_insert_with(Doc::default))
    }

    /// Makes an edit to a document: whether it changed it. Everything is checked before
    /// anything changes.
    pub(crate) fn edit_doc(&mut self, op: Op) -> Result<bool, Error> {
        let sheet = sheet_of(&op).expect("a document's operation").to_owned();
        self.doc_of(&sheet)?;
        edit(self.doc_mut(&sheet)?, op)
    }

    /// Sets a document's page, checked (`is_page`) by the caller: as a file is read.
    pub(crate) fn set_doc_page(&mut self, sheet: &str, page: DocPage) -> Result<(), Error> {
        self.doc_mut(sheet)?.page = page;
        Ok(())
    }

    /// The operations that undo an edit to a document exactly, applied in order after it:
    /// worked out before it. `None` when it would be refused.
    pub(crate) fn doc_inverse(&self, op: &Op) -> Option<Vec<Op>> {
        let doc = self.doc_of(sheet_of(op)?).ok()?;
        inverse(doc, op)
    }
}

/// Makes an edit to a document: whether it changed it, or why it is refused (and then it
/// changed nothing).
#[allow(clippy::too_many_lines)] // One arm for each operation.
pub(crate) fn edit(doc: &mut Doc, op: Op) -> Result<bool, Error> {
    match op {
        Op::InsertText {
            paragraph,
            at,
            text,
            marks,
            ..
        } => {
            let marks = marks.map(checked_marks).transpose()?;
            one(doc, &paragraph, |p| {
                text::check_offset(p, at)?;
                text::check_text(&text)?;
                let marks = marks.unwrap_or_else(|| text::marks_at(p, at));
                let at = text::cut(&mut p.runs, at);
                p.runs.insert(at, Run { text, marks });
                text::normalize(&mut p.runs);
                Ok(())
            })
        }
        Op::DeleteText {
            paragraph,
            from,
            to,
            ..
        } => one(doc, &paragraph, |p| {
            text::check_span(p, from, to)?;
            let first = text::cut(&mut p.runs, from);
            let last = text::cut(&mut p.runs, to);
            p.runs.drain(first..last);
            text::normalize(&mut p.runs);
            Ok(())
        }),
        Op::FormatText {
            paragraph,
            from,
            to,
            marks,
            ..
        } => {
            let given = checked_marks(marks.given())?;
            let marks = marks.with_values(given);
            one(doc, &paragraph, |p| {
                text::check_span(p, from, to)?;
                let first = text::cut(&mut p.runs, from);
                let last = text::cut(&mut p.runs, to);
                for run in &mut p.runs[first..last] {
                    marks.apply(&mut run.marks);
                }
                text::normalize(&mut p.runs);
                Ok(())
            })
        }
        Op::SplitParagraph {
            paragraph, at, id, ..
        } => {
            let index = find(doc, &paragraph)?;
            check_new_id(doc, &id, &BTreeSet::new())?;
            let mut p = doc.paragraphs[index].clone();
            text::check_offset(&p, at)?;
            let at_end = at == text::paragraph_length(&p);
            let cut = text::cut(&mut p.runs, at);
            let rest = p.runs.split_off(cut);
            text::normalize(&mut p.runs);
            let style = match styles::next_of(&p.style) {
                Some(next) if at_end => next.to_owned(),
                _ => p.style.clone(),
            };
            let mut new = Paragraph::new(id, style).setting_as(&p);
            new.runs = rest;
            text::normalize(&mut new.runs);
            doc.paragraphs[index] = p;
            doc.paragraphs.insert(index + 1, new);
            Ok(true)
        }
        Op::JoinParagraphs { paragraph, .. } => {
            let index = find(doc, &paragraph)?;
            if index + 1 == doc.paragraphs.len() {
                return Err(Error::InvalidDoc(format!(
                    "{paragraph:?} is the document's last paragraph: there is none after it to join"
                )));
            }
            let next = doc.paragraphs.remove(index + 1);
            let p = &mut doc.paragraphs[index];
            p.runs.extend(next.runs);
            text::normalize(&mut p.runs);
            Ok(true)
        }
        Op::SetParagraph {
            paragraph,
            style,
            settings,
            ..
        } => {
            if let Some(style) = &style {
                check_style(style)?;
            }
            let settings = settings.unwrap_or_default();
            check_settings(&settings.given())?;
            one(doc, &paragraph, |p| {
                if let Some(style) = &style {
                    p.style.clone_from(style);
                }
                settings.apply(p);
                Ok(())
            })
        }
        Op::InsertParagraphs {
            after, paragraphs, ..
        } => {
            let at = match &after {
                Some(after) => find(doc, after)? + 1,
                None => 0,
            };
            let new = checked_paragraphs(doc, paragraphs, false)?;
            let changed = !new.is_empty();
            doc.paragraphs.splice(at..at, new);
            Ok(changed)
        }
        Op::RemoveParagraphs { paragraphs, .. } => {
            let mut gone = BTreeSet::new();
            for id in &paragraphs {
                find(doc, id)?;
                gone.insert(id.as_str());
            }
            if gone.len() == doc.paragraphs.len() {
                return Err(Error::InvalidDoc(
                    "a document keeps at least one paragraph: removing all of them is refused"
                        .to_owned(),
                ));
            }
            doc.paragraphs.retain(|p| !gone.contains(p.id.as_str()));
            Ok(!gone.is_empty())
        }
        Op::SetDoc { paragraphs, .. } => {
            if paragraphs.is_empty() {
                return Err(Error::InvalidDoc(
                    "a document has at least one paragraph".to_owned(),
                ));
            }
            let new = checked_paragraphs(doc, paragraphs, true)?;
            let changed = new != doc.paragraphs;
            doc.paragraphs = new;
            Ok(changed)
        }
        _ => unreachable!("not a document's operation"),
    }
}

/// The operations that undo an edit to a document, applied in order after it, worked out from
/// the document before it: `None` when it would be refused.
#[allow(clippy::too_many_lines)] // One arm for each operation.
fn inverse(doc: &Doc, op: &Op) -> Option<Vec<Op>> {
    let sheet = sheet_of(op)?.to_owned();
    let paragraph_of = |id: &str| doc.paragraphs.iter().find(|p| p.id == id);
    Some(match op {
        Op::InsertText {
            paragraph,
            at,
            text,
            ..
        } => {
            if text.is_empty() {
                return Some(Vec::new());
            }
            vec![Op::DeleteText {
                sheet,
                paragraph: paragraph.clone(),
                from: *at,
                to: at + text::length(text),
            }]
        }
        Op::DeleteText {
            paragraph,
            from,
            to,
            ..
        } => text::pieces(paragraph_of(paragraph)?, *from, *to)?
            .into_iter()
            .map(|(at, run)| Op::InsertText {
                sheet: sheet.clone(),
                paragraph: paragraph.clone(),
                at,
                text: run.text,
                marks: Some(run.marks),
            })
            .collect(),
        Op::FormatText {
            paragraph,
            from,
            to,
            marks,
            ..
        } => {
            let mut back: Vec<(u32, u32, MarkChanges)> = Vec::new();
            for (at, run) in text::pieces(paragraph_of(paragraph)?, *from, *to)? {
                let end = at + text::length(&run.text);
                let undo = marks.undoing(&run.marks);
                match back.last_mut() {
                    Some((_, last_end, last)) if *last == undo => *last_end = end,
                    _ => back.push((at, end, undo)),
                }
            }
            back.into_iter()
                .map(|(from, to, marks)| Op::FormatText {
                    sheet: sheet.clone(),
                    paragraph: paragraph.clone(),
                    from,
                    to,
                    marks,
                })
                .collect()
        }
        Op::SplitParagraph { paragraph, .. } => vec![Op::JoinParagraphs {
            sheet,
            paragraph: paragraph.clone(),
        }],
        Op::JoinParagraphs { paragraph, .. } => {
            let index = doc.paragraphs.iter().position(|p| p.id == *paragraph)?;
            let (first, next) = (&doc.paragraphs[index], doc.paragraphs.get(index + 1)?);
            let mut back = vec![Op::SplitParagraph {
                sheet: sheet.clone(),
                paragraph: paragraph.clone(),
                at: text::paragraph_length(first),
                id: next.id.clone(),
            }];
            // The split gives the paragraph made its first's style (or its next style, when it
            // is at the end of the text, as it is when the one joined away had none) and what
            // it sets: the one joined away is given back its own.
            let style = match styles::next_of(&first.style) {
                Some(style) if next.runs.is_empty() => style,
                _ => first.style.as_str(),
            };
            if next.style != style || !next.sets_as(first) {
                back.push(Op::SetParagraph {
                    sheet,
                    paragraph: next.id.clone(),
                    style: (next.style != style).then(|| next.style.clone()),
                    settings: (!next.sets_as(first)).then(|| ParagraphChanges::all_of(next)),
                });
            }
            back
        }
        Op::SetParagraph {
            paragraph,
            style,
            settings,
            ..
        } => {
            let was = paragraph_of(paragraph)?;
            let style = style
                .as_ref()
                .filter(|style| **style != was.style)
                .map(|_| was.style.clone());
            let settings = settings
                .as_ref()
                .map(|settings| settings.undoing(was))
                .filter(|settings| !settings.is_empty());
            if style.is_none() && settings.is_none() {
                return Some(Vec::new());
            }
            vec![Op::SetParagraph {
                sheet,
                paragraph: paragraph.clone(),
                style,
                settings,
            }]
        }
        Op::InsertParagraphs { paragraphs, .. } => {
            if paragraphs.is_empty() {
                return Some(Vec::new());
            }
            vec![Op::RemoveParagraphs {
                sheet,
                paragraphs: paragraphs.iter().map(|p| p.id.clone()).collect(),
            }]
        }
        Op::RemoveParagraphs { paragraphs, .. } => {
            // Each run of paragraphs taken out side by side, put back after the one before it.
            let gone: BTreeSet<&str> = paragraphs.iter().map(String::as_str).collect();
            let mut back: Vec<Op> = Vec::new();
            let mut after: Option<String> = None;
            let mut open = false;
            for p in &doc.paragraphs {
                if !gone.contains(p.id.as_str()) {
                    after = Some(p.id.clone());
                    open = false;
                    continue;
                }
                if let (true, Some(Op::InsertParagraphs { paragraphs, .. })) =
                    (open, back.last_mut())
                {
                    paragraphs.push(p.clone());
                } else {
                    back.push(Op::InsertParagraphs {
                        sheet: sheet.clone(),
                        after: after.clone(),
                        paragraphs: vec![p.clone()],
                    });
                    open = true;
                }
            }
            back
        }
        Op::SetDoc { .. } => vec![Op::SetDoc {
            sheet,
            paragraphs: doc.paragraphs.clone(),
        }],
        _ => return None,
    })
}

/// An edit to one paragraph, made on a copy of it, put in its place when it is taken: whether
/// it changed it.
fn one(
    doc: &mut Doc,
    id: &str,
    change: impl FnOnce(&mut Paragraph) -> Result<(), Error>,
) -> Result<bool, Error> {
    let index = find(doc, id)?;
    let mut p = doc.paragraphs[index].clone();
    change(&mut p)?;
    let changed = p != doc.paragraphs[index];
    doc.paragraphs[index] = p;
    Ok(changed)
}

/// The index of a paragraph in a document.
fn find(doc: &Doc, id: &str) -> Result<usize, Error> {
    doc.paragraphs
        .iter()
        .position(|p| p.id == id)
        .ok_or_else(|| Error::UnknownParagraph(id.to_owned()))
}

/// Refuses an ID that is not one, or that the document (or `taken`) has.
fn check_new_id(doc: &Doc, id: &str, taken: &BTreeSet<String>) -> Result<(), Error> {
    crate::objects::check_id(id)?;
    if taken.contains(id) || doc.paragraphs.iter().any(|p| p.id == id) {
        return Err(Error::DuplicateId {
            kind: "paragraph",
            id: id.to_owned(),
        });
    }
    Ok(())
}

fn check_style(style: &str) -> Result<(), Error> {
    if styles::is_style(style) {
        Ok(())
    } else {
        Err(Error::UnknownStyle(style.to_owned()))
    }
}

/// Paragraphs given whole (pasted, or a document written whole), as they are kept: each
/// checked, its runs joined where their marks are the same, its label dropped. Their IDs are
/// unique among them, and (unless they replace the document's) not the document's.
fn checked_paragraphs(
    doc: &Doc,
    paragraphs: Vec<Paragraph>,
    replacing: bool,
) -> Result<Vec<Paragraph>, Error> {
    let empty = Doc {
        page: doc.page,
        paragraphs: Vec::new(),
    };
    let against = if replacing { &empty } else { doc };
    let mut taken = BTreeSet::new();
    let mut kept = Vec::with_capacity(paragraphs.len());
    for mut paragraph in paragraphs {
        check_new_id(against, &paragraph.id, &taken)?;
        taken.insert(paragraph.id.clone());
        check_style(&paragraph.style)?;
        check_settings(&paragraph)?;
        for run in &mut paragraph.runs {
            text::check_text(&run.text)?;
            run.marks = checked_marks(std::mem::take(&mut run.marks))?;
        }
        text::normalize(&mut paragraph.runs);
        paragraph.label = None;
        kept.push(paragraph);
    }
    Ok(kept)
}

/// Marks as they are kept: colours as `#RRGGBB`.
fn checked_marks(mut marks: Marks) -> Result<Marks, Error> {
    let invalid = |why: &str| Err(Error::InvalidDoc(why.to_owned()));
    if let Some(font) = &marks.font
        && font.trim().is_empty()
    {
        return invalid("a font's name is empty");
    }
    if let Some(size) = marks.size
        && !(1.0..=MAX_FONT_SIZE).contains(&size)
    {
        return Err(Error::InvalidDoc(format!(
            "a font size of {size} points is not one: it is 1 to {MAX_FONT_SIZE}"
        )));
    }
    for color in [&mut marks.color, &mut marks.highlight]
        .into_iter()
        .flatten()
    {
        if crate::format::normalize_color(color).is_err() {
            return Err(Error::InvalidDoc(format!(
                "{color:?} is not a colour: one is written as #RRGGBB"
            )));
        }
        color.make_ascii_uppercase();
    }
    Ok(marks)
}

/// Refuses what a paragraph cannot set apart from its style.
fn check_settings(paragraph: &Paragraph) -> Result<(), Error> {
    let invalid = |why: String| Err(Error::InvalidDoc(why));
    for (name, value) in [
        ("indentLeft", paragraph.indent_left),
        ("indentRight", paragraph.indent_right),
        ("indentFirst", paragraph.indent_first),
    ] {
        if value.is_some_and(|v| !v.is_finite()) {
            return invalid(format!("{name} is not a number of points"));
        }
    }
    for (name, value) in [
        ("spaceBefore", paragraph.space_before),
        ("spaceAfter", paragraph.space_after),
    ] {
        if value.is_some_and(|v| !v.is_finite() || v < 0.0) {
            return invalid(format!("{name} is not a number of points, 0 or more"));
        }
    }
    if paragraph
        .line_spacing
        .is_some_and(|v| !v.is_finite() || v <= 0.0)
    {
        return invalid("lineSpacing is not a multiple of a line above 0".to_owned());
    }
    match &paragraph.list {
        Some(list) if list.level() >= label::LEVELS => invalid(format!(
            "a list's level is 0 to {}, not {}",
            label::LEVELS - 1,
            list.level()
        )),
        Some(ParagraphList::Bullet {
            bullet: Some(bullet),
            ..
        }) if bullet.chars().count() != 1 || text::check_text(bullet).is_err() => invalid(format!(
            "{bullet:?} is not a bullet: one is a single character"
        )),
        _ => Ok(()),
    }
}

/// Whether a page can be a document's: its width and height above 0, its margins 0 or more and
/// leaving room between them. Every number finite.
pub(crate) fn is_page(page: &DocPage) -> bool {
    let margins = &page.margins;
    let lengths = [page.width, page.height];
    let edges = [margins.top, margins.right, margins.bottom, margins.left];
    lengths.iter().all(|v| v.is_finite() && *v > 0.0)
        && edges.iter().all(|v| v.is_finite() && *v >= 0.0)
        && margins.left + margins.right < page.width
        && margins.top + margins.bottom < page.height
}

/// Refuses a document to put back (by a restore) that is not as a document is kept.
pub(crate) fn check_doc(doc: &Doc) -> Result<(), Error> {
    if !is_page(&doc.page) {
        return Err(Error::InvalidRestore(
            "a document's page to put back is not one",
        ));
    }
    if doc.paragraphs.is_empty() {
        return Err(Error::InvalidRestore(
            "a document to put back has no paragraph",
        ));
    }
    if checked_paragraphs(doc, doc.paragraphs.clone(), true)? != doc.paragraphs {
        return Err(Error::InvalidRestore(
            "a document to put back is not as a document keeps one",
        ));
    }
    Ok(())
}
