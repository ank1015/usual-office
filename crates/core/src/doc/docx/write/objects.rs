//! Inline drawings, links, fields and section decoration.
use super::{Run, Stories, color_value, note_name, run_properties, units, xml};
use crate::doc::docx::names::{EMU, PIC};
use crate::{DocBorder, DocBorderStyle, DocObject, Toc};

pub(super) fn run<'a>(x: &mut xml::Writer, run: &'a Run, stories: &mut Stories<'a>) {
    let marks = &run.marks;
    if let Some(link) = &marks.link {
        if let Some(anchor) = link.strip_prefix('#') {
            x.open(
                "w:hyperlink",
                &[(
                    "w:anchor",
                    &format!("Paragraph{}", stories.bookmarks[anchor]),
                )],
            );
        } else {
            x.open(
                "w:hyperlink",
                &[("r:id", &stories.rels.add("hyperlink", link))],
            );
        }
    }
    let field = match marks.object {
        Some(DocObject::Page) => Some("PAGE"),
        Some(DocObject::Pages) => Some("NUMPAGES"),
        _ => None,
    };
    if let Some(instr) = field {
        // Word computes these when it paginates. The engine has no page layout.
        x.open("w:fldSimple", &[("w:instr", instr), ("w:dirty", "true")]);
    }
    x.open("w:r", &[]);
    let style = if marks.link.is_some() {
        Some("Hyperlink")
    } else if let Some(DocObject::Note { note }) = &marks.object {
        stories
            .notes
            .get(note.as_str())
            .map(|(kind, _)| super::note_style(*kind))
    } else {
        None
    };
    run_properties(x, marks, style);
    match &marks.object {
        Some(DocObject::Picture {
            format,
            bytes,
            width,
            height,
            alt,
        }) => {
            let (id, rel) = stories.image(*format, bytes);
            drawing(x, &id, &rel, *width, *height, alt.as_deref());
        }
        Some(DocObject::Note { note }) => {
            if let Some(&(kind, id)) = stories.notes.get(note.as_str()) {
                x.empty(
                    &format!("w:{}Reference", note_name(kind)),
                    &[("w:id", &id.to_string())],
                );
            }
        }
        Some(DocObject::Page | DocObject::Pages) => x.leaf("w:t", &[], "1"),
        Some(DocObject::Cell { .. }) => {
            unreachable!("cell display text is resolved before writing")
        }
        None => x.leaf("w:t", &[("xml:space", "preserve")], &run.text),
    }
    x.close("w:r");
    if field.is_some() {
        x.close("w:fldSimple");
    }
    if marks.link.is_some() {
        x.close("w:hyperlink");
    }
}

fn drawing(x: &mut xml::Writer, id: &str, rel: &str, width: f64, height: f64, alt: Option<&str>) {
    let (cx, cy) = (
        units(width, EMU).max(1).to_string(),
        units(height, EMU).max(1).to_string(),
    );
    let extent = [("cx", cx.as_str()), ("cy", cy.as_str())];
    let name = format!("Picture {id}");
    x.open("w:drawing", &[]);
    x.open("wp:inline", &[]);
    x.empty("wp:extent", &extent);
    let mut attrs = vec![("id", id), ("name", &name)];
    if let Some(alt) = alt {
        attrs.push(("descr", alt));
    }
    x.empty("wp:docPr", &attrs);
    x.open("a:graphic", &[]);
    x.open("a:graphicData", &[("uri", PIC)]);
    x.open("pic:pic", &[]);
    x.open("pic:nvPicPr", &[]);
    x.empty("pic:cNvPr", &[("id", "0"), ("name", &name)]);
    x.empty("pic:cNvPicPr", &[]);
    x.close("pic:nvPicPr");
    x.open("pic:blipFill", &[]);
    x.empty("a:blip", &[("r:embed", rel)]);
    x.open("a:stretch", &[]);
    x.empty("a:fillRect", &[]);
    x.close("a:stretch");
    x.close("pic:blipFill");
    x.open("pic:spPr", &[]);
    x.open("a:xfrm", &[]);
    x.empty("a:off", &[("x", "0"), ("y", "0")]);
    x.empty("a:ext", &extent);
    x.close("a:xfrm");
    x.open("a:prstGeom", &[("prst", "rect")]);
    x.empty("a:avLst", &[]);
    x.close("a:prstGeom");
    for tag in [
        "pic:spPr",
        "pic:pic",
        "a:graphicData",
        "a:graphic",
        "wp:inline",
        "w:drawing",
    ] {
        x.close(tag);
    }
}

pub(super) fn toc(x: &mut xml::Writer, t: &Toc) {
    let marker = |x: &mut xml::Writer, kind: &str| {
        x.open("w:r", &[]);
        x.empty("w:fldChar", &[("w:fldCharType", kind)]);
        x.close("w:r");
    };
    x.open("w:p", &[]);
    marker(x, "begin");
    x.open("w:r", &[]);
    x.leaf(
        "w:instrText",
        &[("xml:space", "preserve")],
        &format!(r#" TOC \o "1-{}" "#, t.levels),
    );
    x.close("w:r");
    marker(x, "separate");
    for (i, entry) in t.entries.iter().flatten().enumerate() {
        if i > 0 {
            x.close("w:p");
            x.open("w:p", &[]);
        }
        x.open("w:r", &[]);
        x.leaf("w:t", &[("xml:space", "preserve")], &entry.text);
        x.close("w:r");
    }
    marker(x, "end");
    x.close("w:p");
}

pub(super) fn page_border(x: &mut xml::Writer, b: &DocBorder) {
    let style = match b.style {
        DocBorderStyle::Single => "single",
        DocBorderStyle::Double => "double",
        DocBorderStyle::Dotted => "dotted",
        DocBorderStyle::Dashed => "dashed",
    };
    x.open("w:pgBorders", &[("w:offsetFrom", "page")]);
    for tag in ["w:top", "w:left", "w:bottom", "w:right"] {
        x.empty(
            tag,
            &[
                ("w:val", style),
                ("w:sz", &units(b.width, 8.).clamp(2, 96).to_string()),
                ("w:color", color_value(&b.color)),
                ("w:space", &units(b.offset, 1.).clamp(0, 31).to_string()),
            ],
        );
    }
    x.close("w:pgBorders");
}
