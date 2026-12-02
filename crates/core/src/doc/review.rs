//! Tracked text and paragraph breaks are resolved into the same edits a person would make.
use super::{Doc, DocBlock, DocRange, MarkChanges, Paragraph, ParagraphChanges, Suggestion, text};
use crate::{Change, Error, Op};

pub(crate) fn check_suggestions(marks: [&Option<Suggestion>; 2]) -> Result<(), Error> {
    for mark in marks.into_iter().flatten() {
        crate::objects::check_id(&mark.id)?;
        if mark.author.trim().is_empty() || !crate::objects::check_time(mark.time) {
            return Err(Error::InvalidDoc(
                "a suggestion needs an author and a time in milliseconds since 1970".into(),
            ));
        }
    }
    Ok(())
}

impl Doc {
    /// Paragraphs in body reading order (including cells), then the other parts.
    pub(crate) fn all_paragraphs(&self) -> Vec<&Paragraph> {
        let mut all = Vec::new();
        for b in &self.blocks {
            match b {
                DocBlock::Paragraph(p) => all.push(p),
                DocBlock::Table(t) => all.extend(
                    t.rows
                        .iter()
                        .flat_map(|r| &r.cells)
                        .flat_map(|c| &c.paragraphs),
                ),
                DocBlock::Toc(_) => {}
            }
        }
        all.extend(&self.header);
        all.extend(&self.footer);
        all.extend(self.notes.iter().flat_map(|n| &n.paragraphs));
        all
    }

    pub(crate) fn has_suggestions(&self) -> bool {
        self.all_paragraphs().iter().any(|p| {
            p.inserted.is_some()
                || p.joined.is_some()
                || p.runs
                    .iter()
                    .any(|r| r.marks.inserted.is_some() || r.marks.deleted.is_some())
        })
    }
}

pub(crate) fn check_range(doc: &Doc, range: &DocRange) -> Result<(), Error> {
    if range.deleted && range.from != range.to {
        return Err(Error::InvalidComment(
            "a deleted comment range is collapsed",
        ));
    }
    let paragraphs = doc.all_paragraphs();
    // A body can consist entirely of tables of contents. Keep the last known place
    // until there is a paragraph again.
    if range.deleted && paragraphs.is_empty() && range.from.at == 0 {
        return Ok(());
    }
    let index = |place: &super::DocPlace| {
        let i = paragraphs
            .iter()
            .position(|p| p.id == place.paragraph)
            .ok_or_else(|| Error::UnknownParagraph(place.paragraph.clone()))?;
        text::check_offset(paragraphs[i], place.at)?;
        Ok::<_, Error>((i, place.at))
    };
    if index(&range.from)? > index(&range.to)? {
        return Err(Error::InvalidComment(
            "the end of a comment precedes its start",
        ));
    }
    Ok(())
}

pub(crate) fn decision(doc: &Doc, op: &Op) -> Option<Vec<Op>> {
    let (sheet, ids, accept) = match op {
        Op::AcceptSuggestions { sheet, ids } => (sheet, ids, true),
        Op::RejectSuggestions { sheet, ids } => (sheet, ids, false),
        _ => return None,
    };
    let selected = |mark: &Option<Suggestion>| {
        mark.as_ref()
            .is_some_and(|m| ids.as_ref().is_none_or(|ids| ids.contains(&m.id)))
    };
    let mut ops = Vec::new();
    // Resolve nested content before a reference to it can disappear.
    for p in doc.all_paragraphs().into_iter().rev() {
        let mut to = text::paragraph_length(p);
        for run in p.runs.iter().rev() {
            let from = to - text::length(&run.text);
            let inserted = selected(&run.marks.inserted);
            let deleted = selected(&run.marks.deleted);
            if (accept && deleted) || (!accept && inserted) {
                ops.push(Op::DeleteText {
                    sheet: sheet.clone(),
                    paragraph: p.id.clone(),
                    from,
                    to,
                });
            } else if inserted || deleted {
                ops.push(Op::FormatText {
                    sheet: sheet.clone(),
                    paragraph: p.id.clone(),
                    from,
                    to,
                    marks: MarkChanges {
                        inserted: cleared(inserted),
                        deleted: cleared(deleted),
                        ..Default::default()
                    },
                });
            }
            to = from;
        }
        let inserted = selected(&p.inserted);
        let joined = selected(&p.joined);
        if inserted || joined {
            ops.push(settings(
                sheet,
                &p.id,
                ParagraphChanges {
                    inserted: cleared(inserted),
                    joined: cleared(joined),
                    ..Default::default()
                },
            ));
        }
        if let Some(next) = doc.following(&p.id)
            && ((accept && joined) || (!accept && selected(&next.inserted)))
        {
            ops.push(Op::JoinParagraphs {
                sheet: sheet.clone(),
                paragraph: p.id.clone(),
            });
        }
    }
    Some(ops)
}

fn cleared<T>(clear: bool) -> Change<T> {
    if clear { Change::Clear } else { Change::Keep }
}

fn settings(sheet: &str, paragraph: &str, changes: ParagraphChanges) -> Op {
    Op::SetParagraph {
        sheet: sheet.into(),
        paragraph: paragraph.into(),
        style: None,
        settings: Some(changes),
    }
}
