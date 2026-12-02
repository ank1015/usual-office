//! Reading a .docx into a document (DOCS-FILE-005 to 008): its paragraphs in order, wherever
//! they are (the body, tables, text boxes), each with the nearest of the document's styles and,
//! as its own formatting, what makes it look as it did; its lists; its page. What a document
//! has no place for is left out, and counted.

use std::collections::HashMap;

use super::{
    DocxLeftOut, DocxRead, HALF_POINTS, HIGHLIGHTS, LINES, STYLE_IDS, TWIPS, W, from_units, units,
};
use crate::Error;
use crate::doc::label::{self, LEVELS};
use crate::doc::model::{
    Doc, DocMargins, DocPage, DocStyle, LETTER, Marks, NumberingFormat, Paragraph, ParagraphAlign,
    ParagraphList, Run, TextScript,
};
use crate::doc::{MAX_FONT_SIZE, is_page, styles, text};
use crate::ooxml::xml::{self, Element, Node};
use crate::ooxml::zip::Archive;

const MC: &str = "http://schemas.openxmlformats.org/markup-compatibility/2006";
const MATH: &str = "http://schemas.openxmlformats.org/officeDocument/2006/math";
const DRAWING: &str = "http://schemas.openxmlformats.org/drawingml/2006/main";
const PACKAGE_RELATIONSHIPS: &str = "http://schemas.openxmlformats.org/package/2006/relationships";

fn invalid(why: impl Into<String>) -> Error {
    Error::InvalidDocx(why.into())
}

/// Reads a .docx.
pub(crate) fn read(bytes: &[u8]) -> Result<DocxRead, Error> {
    let archive = Archive::new(bytes).map_err(invalid)?;
    let part = |name: &str| -> Result<Option<Element>, Error> {
        match archive.read(name).map_err(invalid)? {
            Some(bytes) => xml::parse(&bytes)
                .map(Some)
                .map_err(|why| invalid(format!("{name}: {why}"))),
            None => Ok(None),
        }
    };
    // The document part is where the package's relationships say, as Word finds it.
    let main = part("_rels/.rels")?
        .and_then(|rels| target(&rels, "officeDocument", ""))
        .unwrap_or_else(|| "word/document.xml".to_owned());
    let document = part(&main)?.ok_or_else(|| invalid("it has no document part"))?;
    let (folder, file) = main.rsplit_once('/').unwrap_or(("", main.as_str()));
    let rels = part(&format!("{folder}/_rels/{file}.rels"))?;
    let related = |kind: &str| rels.as_ref().and_then(|rels| target(rels, kind, folder));
    let theme = match related("theme") {
        Some(name) => part(&name)?,
        None => None,
    };
    let styles = match related("styles") {
        Some(name) => part(&name)?,
        None => None,
    };
    let numbering = match related("numbering") {
        Some(name) => part(&name)?,
        None => None,
    };
    let body = document
        .child(W, "body")
        .ok_or_else(|| invalid("its document part has no body"))?;
    let mut reader = Reader {
        styles: Styles::new(styles.as_ref(), theme.as_ref()),
        numbering: Numbering::new(numbering.as_ref()),
        ours: styles::all(),
        paragraphs: Vec::new(),
        left_out: DocxLeftOut::default(),
        fields: Vec::new(),
        contexts: Vec::new(),
    };
    reader.blocks(body);
    reader.contextual_spacing();
    let page = body.child(W, "sectPr").and_then(page_of).unwrap_or(LETTER);
    let mut paragraphs = reader.paragraphs;
    if paragraphs.is_empty() {
        paragraphs = Doc::default().paragraphs().cloned().collect();
    }
    for (index, paragraph) in paragraphs.iter_mut().enumerate() {
        paragraph.id = format!("p{}", index + 1);
    }
    Ok(DocxRead {
        doc: Doc {
            page,
            blocks: paragraphs
                .into_iter()
                .map(crate::DocBlock::Paragraph)
                .collect(),
            ..Doc::default()
        },
        left_out: reader.left_out,
    })
}

/// The part a relationship of a kind points to, from the folder of the part it is of.
fn target(rels: &Element, kind: &str, folder: &str) -> Option<String> {
    let found = rels.elements().find(|r| {
        r.is(PACKAGE_RELATIONSHIPS, "Relationship")
            && r.attr("", "TargetMode") != Some("External")
            && r.attr("", "Type")
                .and_then(|t| t.rsplit('/').next())
                .is_some_and(|t| t == kind)
    })?;
    let target = found.attr("", "Target")?;
    if let Some(absolute) = target.strip_prefix('/') {
        return Some(absolute.to_owned());
    }
    let mut path: Vec<&str> = folder.split('/').filter(|s| !s.is_empty()).collect();
    for piece in target.split('/') {
        match piece {
            ".." => {
                path.pop();
            }
            "." | "" => {}
            piece => path.push(piece),
        }
    }
    Some(path.join("/"))
}

/// An element's `w:val`.
fn val(element: &Element) -> Option<&str> {
    element.attr(W, "val")
}

fn integer(element: &Element, name: &str) -> Option<u32> {
    element.attr(W, name)?.trim().parse().ok()
}

fn number(element: &Element, name: &str) -> Option<f64> {
    element
        .attr(W, name)?
        .trim()
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite())
}

/// A toggle's value: on unless its `w:val` turns it off.
fn on(element: &Element) -> bool {
    !matches!(val(element), Some("0" | "false" | "off"))
}

/// A colour as `#RRGGBB`, from Word's `RRGGBB`: `None` for `auto` or what is not one.
fn hex(value: &str) -> Option<String> {
    (value.len() == 6 && value.bytes().all(|b| b.is_ascii_hexdigit()))
        .then(|| format!("#{}", value.to_ascii_uppercase()))
}

/// The page a section has: its size and margins, when they make a page.
fn page_of(section: &Element) -> Option<DocPage> {
    let size = section.child(W, "pgSz");
    let margins = section.child(W, "pgMar");
    let length = |element: Option<&Element>, name: &str, default: f64| {
        element
            .and_then(|e| number(e, name))
            .map_or(default, |twips| from_units(twips.abs(), TWIPS))
    };
    let page = DocPage {
        width: length(size, "w", LETTER.width),
        height: length(size, "h", LETTER.height),
        margins: DocMargins {
            top: length(margins, "top", LETTER.margins.top),
            right: length(margins, "right", LETTER.margins.right),
            bottom: length(margins, "bottom", LETTER.margins.bottom),
            left: length(margins, "left", LETTER.margins.left),
        },
        ..LETTER
    };
    is_page(&page).then_some(page)
}

/// Run properties, each as a file sets it (or not). A script and a highlight can also be set to
/// none, over a style's.
#[derive(Debug, Clone, Default)]
#[allow(clippy::option_option)] // Not set, set to none, or set to one.
struct RunProps {
    bold: Option<bool>,
    italic: Option<bool>,
    underline: Option<bool>,
    strike: Option<bool>,
    script: Option<Option<TextScript>>,
    font: Option<String>,
    size: Option<f64>,
    color: Option<String>,
    highlight: Option<Option<String>>,
    hidden: Option<bool>,
}

impl RunProps {
    /// These, with what `over` sets in their place.
    fn under(&mut self, over: &Self) {
        macro_rules! take {
            ($($field:ident),*) => {
                $(if over.$field.is_some() {
                    self.$field.clone_from(&over.$field);
                })*
            };
        }
        take!(
            bold, italic, underline, strike, script, font, size, color, highlight, hidden
        );
    }
}

/// Paragraph properties, each as a file sets it (or not).
#[derive(Debug, Clone, Default)]
struct ParagraphProps {
    align: Option<ParagraphAlign>,
    left: Option<f64>,
    right: Option<f64>,
    first: Option<f64>,
    before: Option<f64>,
    after: Option<f64>,
    line: Option<f64>,
    num: Option<u32>,
    level: Option<u8>,
    /// No space between it and the paragraphs of its style beside it.
    contextual: Option<bool>,
}

impl ParagraphProps {
    fn under(&mut self, over: &Self) {
        macro_rules! take {
            ($($field:ident),*) => {
                $(if over.$field.is_some() {
                    self.$field = over.$field;
                })*
            };
        }
        take!(
            align, left, right, first, before, after, line, num, level, contextual
        );
    }
}

/// The theme's fonts: its headings' (major) and its body's (minor).
#[derive(Debug, Default)]
struct ThemeFonts {
    major: Option<String>,
    minor: Option<String>,
}

fn run_props(rpr: &Element, theme: &ThemeFonts) -> RunProps {
    let mut props = RunProps::default();
    for e in rpr.elements() {
        if e.ns != W {
            continue;
        }
        match e.name.as_str() {
            "b" => props.bold = Some(on(e)),
            "i" => props.italic = Some(on(e)),
            "strike" => props.strike = Some(on(e)),
            "dstrike" if on(e) => props.strike = Some(true),
            "u" => props.underline = Some(val(e) != Some("none")),
            "vertAlign" => {
                props.script = Some(match val(e) {
                    Some("subscript") => Some(TextScript::Sub),
                    Some("superscript") => Some(TextScript::Super),
                    _ => None,
                });
            }
            "rFonts" => {
                let themed = e
                    .attr(W, "asciiTheme")
                    .or_else(|| e.attr(W, "hAnsiTheme"))
                    .and_then(|t| {
                        if t.starts_with("major") {
                            theme.major.clone()
                        } else if t.starts_with("minor") {
                            theme.minor.clone()
                        } else {
                            None
                        }
                    });
                let font = themed.or_else(|| {
                    e.attr(W, "ascii")
                        .or_else(|| e.attr(W, "hAnsi"))
                        .map(str::to_owned)
                });
                if let Some(font) = font.filter(|f| !f.trim().is_empty()) {
                    props.font = Some(font.trim().to_owned());
                }
            }
            "sz" => {
                if let Some(half) = number(e, "val") {
                    props.size = Some(from_units(half, HALF_POINTS).clamp(1.0, MAX_FONT_SIZE));
                }
            }
            "color" => {
                if let Some(value) = val(e) {
                    // `auto` is the text's colour where none is given: black, on white.
                    props.color = Some(hex(value).unwrap_or_else(|| "#000000".to_owned()));
                }
            }
            "highlight" => {
                props.highlight = Some(val(e).and_then(|name| {
                    HIGHLIGHTS
                        .iter()
                        .find(|(word, _)| *word == name)
                        .map(|(_, color)| (*color).to_owned())
                }));
            }
            // Shading behind text is shown as its highlight, unless it has one of Word's.
            "shd" if props.highlight.is_none() => {
                if let Some(fill) = e.attr(W, "fill") {
                    props.highlight = Some(hex(fill));
                }
            }
            "vanish" => props.hidden = Some(on(e)),
            _ => {}
        }
    }
    props
}

fn paragraph_props(ppr: &Element) -> ParagraphProps {
    let mut props = ParagraphProps::default();
    for e in ppr.elements() {
        if e.ns != W {
            continue;
        }
        match e.name.as_str() {
            "jc" => {
                props.align = match val(e) {
                    Some("left" | "start") => Some(ParagraphAlign::Left),
                    Some("center") => Some(ParagraphAlign::Center),
                    Some("right" | "end") => Some(ParagraphAlign::Right),
                    Some(
                        "both" | "distribute" | "lowKashida" | "mediumKashida" | "highKashida"
                        | "thaiDistribute",
                    ) => Some(ParagraphAlign::Justify),
                    _ => None,
                };
            }
            "ind" => {
                let twips = |names: &[&str]| {
                    names
                        .iter()
                        .find_map(|name| number(e, name))
                        .map(|v| from_units(v, TWIPS))
                };
                props.left = twips(&["left", "start"]);
                props.right = twips(&["right", "end"]);
                props.first = match (twips(&["hanging"]), twips(&["firstLine"])) {
                    (Some(hanging), _) => Some(-hanging),
                    (None, first) => first,
                };
            }
            "spacing" => {
                props.before = number(e, "before")
                    .filter(|v| *v >= 0.0)
                    .map(|v| from_units(v, TWIPS));
                props.after = number(e, "after")
                    .filter(|v| *v >= 0.0)
                    .map(|v| from_units(v, TWIPS));
                // Spacing of so many points (exact, at least) has no multiple of a line to be.
                if matches!(e.attr(W, "lineRule"), None | Some("auto")) {
                    props.line = number(e, "line")
                        .filter(|v| *v > 0.0)
                        .map(|v| from_units(v, LINES));
                }
            }
            "contextualSpacing" => props.contextual = Some(on(e)),
            "numPr" => {
                if let Some(id) = e.child(W, "numId").and_then(|n| integer(n, "val")) {
                    props.num = Some(id);
                }
                if let Some(level) = e.child(W, "ilvl").and_then(|n| integer(n, "val")) {
                    props.level = Some(u8::try_from(level.min(u32::from(LEVELS - 1))).unwrap_or(0));
                }
            }
            _ => {}
        }
    }
    props
}

/// A style of the file's: its name, what it is based on, and what it sets.
#[derive(Debug)]
struct StyleDef {
    name: String,
    based_on: Option<String>,
    paragraph: bool,
    run: RunProps,
    para: ParagraphProps,
}

/// The file's styles, and its defaults.
#[derive(Debug, Default)]
struct Styles {
    by_id: HashMap<String, StyleDef>,
    default_paragraph: Option<String>,
    run_defaults: RunProps,
    paragraph_defaults: ParagraphProps,
    theme: ThemeFonts,
}

impl Styles {
    fn new(part: Option<&Element>, theme: Option<&Element>) -> Self {
        let mut styles = Self {
            theme: theme.map(theme_fonts).unwrap_or_default(),
            ..Self::default()
        };
        let Some(part) = part else {
            return styles;
        };
        if let Some(defaults) = part.child(W, "docDefaults") {
            if let Some(rpr) = defaults
                .child(W, "rPrDefault")
                .and_then(|d| d.child(W, "rPr"))
            {
                styles.run_defaults = run_props(rpr, &styles.theme);
            }
            if let Some(ppr) = defaults
                .child(W, "pPrDefault")
                .and_then(|d| d.child(W, "pPr"))
            {
                styles.paragraph_defaults = paragraph_props(ppr);
            }
        }
        for style in part.elements().filter(|e| e.is(W, "style")) {
            let Some(id) = style.attr(W, "styleId") else {
                continue;
            };
            let kind = style.attr(W, "type").unwrap_or("paragraph");
            if kind != "paragraph" && kind != "character" {
                continue;
            }
            let paragraph = kind == "paragraph";
            if paragraph && on_default(style) {
                styles.default_paragraph = Some(id.to_owned());
            }
            let def = StyleDef {
                name: style
                    .child(W, "name")
                    .and_then(val)
                    .unwrap_or(id)
                    .to_owned(),
                based_on: style.child(W, "basedOn").and_then(val).map(str::to_owned),
                paragraph,
                run: style
                    .child(W, "rPr")
                    .map(|rpr| run_props(rpr, &styles.theme))
                    .unwrap_or_default(),
                para: style
                    .child(W, "pPr")
                    .map(paragraph_props)
                    .unwrap_or_default(),
            };
            styles.by_id.insert(id.to_owned(), def);
        }
        styles
    }

    /// A style and the ones it is based on, with their IDs, the furthest first.
    fn chain<'a>(&'a self, id: &'a str) -> Vec<(&'a str, &'a StyleDef)> {
        let mut chain: Vec<(&str, &StyleDef)> = Vec::new();
        let mut next = Some(id);
        while let Some(id) = next {
            let Some((id, def)) = self.by_id.get_key_value(id) else {
                break;
            };
            // A style based on itself, round about, is read once.
            if chain.len() == 16 || chain.iter().any(|(seen, _)| seen == id) {
                break;
            }
            chain.push((id, def));
            next = def.based_on.as_deref();
        }
        chain.reverse();
        chain
    }

    /// What a paragraph style sets, with what it is based on and the defaults.
    fn paragraph_style(&self, id: Option<&str>) -> (RunProps, ParagraphProps) {
        let mut run = self.run_defaults.clone();
        let mut para = self.paragraph_defaults.clone();
        if let Some(id) = id.or(self.default_paragraph.as_deref()) {
            for (_, def) in self.chain(id).into_iter().filter(|(_, d)| d.paragraph) {
                run.under(&def.run);
                para.under(&def.para);
            }
        }
        (run, para)
    }

    /// What a character style sets, with what it is based on.
    fn character_style(&self, id: &str) -> RunProps {
        let mut run = RunProps::default();
        for (_, def) in self.chain(id).into_iter().filter(|(_, d)| !d.paragraph) {
            run.under(&def.run);
        }
        run
    }

    /// The document's style nearest a paragraph style of the file's: the one of the same name
    /// or ID, else the nearest it is based on that is one. `None`, with `Normal`, when none is.
    fn ours(&self, id: Option<&str>) -> (&'static str, bool) {
        let Some(id) = id.or(self.default_paragraph.as_deref()) else {
            return (styles::NORMAL, true);
        };
        let builtin = |id: &str, name: &str| {
            // Word gives a list paragraph its List Paragraph style: here, it is a Normal one
            // in a list.
            if name.eq_ignore_ascii_case("List Paragraph") || id == "ListParagraph" {
                return Some(styles::NORMAL);
            }
            STYLE_IDS
                .iter()
                .find(|(ours, word_id, word_name)| {
                    name.eq_ignore_ascii_case(word_name)
                        || name.eq_ignore_ascii_case(ours)
                        || id.eq_ignore_ascii_case(word_id)
                })
                .map(|(ours, _, _)| *ours)
        };
        let chain = self.chain(id);
        if chain.is_empty() {
            // A style the file names but does not have: one of ours by its ID, else Normal.
            let ours = builtin(id, id);
            return (ours.unwrap_or(styles::NORMAL), ours.is_some());
        }
        for (depth, (id, def)) in chain.iter().rev().enumerate() {
            if let Some(ours) = builtin(id, &def.name) {
                return (ours, depth == 0);
            }
        }
        (styles::NORMAL, false)
    }
}

fn on_default(style: &Element) -> bool {
    matches!(style.attr(W, "default"), Some("1" | "true" | "on"))
}

fn theme_fonts(theme: &Element) -> ThemeFonts {
    let find = |name: &str| {
        let mut stack = vec![theme];
        while let Some(e) = stack.pop() {
            if e.is(DRAWING, name) {
                return e
                    .child(DRAWING, "latin")
                    .and_then(|l| l.attr("", "typeface"))
                    .filter(|f| !f.is_empty())
                    .map(str::to_owned);
            }
            stack.extend(e.elements());
        }
        None
    };
    ThemeFonts {
        major: find("majorFont"),
        minor: find("minorFont"),
    }
}

/// A list's level, as the file's numbering has it.
#[derive(Debug, Clone, Default)]
struct Level {
    format: String,
    text: String,
    font: Option<String>,
    para: ParagraphProps,
}

/// The file's lists: each `w:num`'s levels, its abstract list's with the ones it overrides.
#[derive(Debug, Default)]
struct Numbering {
    nums: HashMap<u32, Vec<Option<Level>>>,
}

fn level_of(lvl: &Element) -> Level {
    Level {
        format: lvl
            .child(W, "numFmt")
            .and_then(val)
            .unwrap_or("decimal")
            .to_owned(),
        text: lvl
            .child(W, "lvlText")
            .and_then(val)
            .unwrap_or_default()
            .to_owned(),
        font: lvl
            .child(W, "rPr")
            .and_then(|r| r.child(W, "rFonts"))
            .and_then(|f| f.attr(W, "ascii").or_else(|| f.attr(W, "hAnsi")))
            .map(str::to_owned),
        para: lvl.child(W, "pPr").map(paragraph_props).unwrap_or_default(),
    }
}

fn levels_of(parent: &Element, levels: &mut [Option<Level>]) {
    for lvl in parent.elements().filter(|e| e.is(W, "lvl")) {
        let index = integer(lvl, "ilvl").unwrap_or(0) as usize;
        if let Some(slot) = levels.get_mut(index) {
            *slot = Some(level_of(lvl));
        }
    }
}

impl Numbering {
    fn new(part: Option<&Element>) -> Self {
        let Some(part) = part else {
            return Self::default();
        };
        let mut abstracts: HashMap<String, Vec<Option<Level>>> = HashMap::new();
        for abstract_num in part.elements().filter(|e| e.is(W, "abstractNum")) {
            let mut levels = vec![None; usize::from(LEVELS)];
            levels_of(abstract_num, &mut levels);
            if let Some(id) = abstract_num.attr(W, "abstractNumId") {
                abstracts.insert(id.to_owned(), levels);
            }
        }
        let mut nums = HashMap::new();
        for num in part.elements().filter(|e| e.is(W, "num")) {
            let Some(id) = integer(num, "numId") else {
                continue;
            };
            let mut levels = num
                .child(W, "abstractNumId")
                .and_then(val)
                .and_then(|a| abstracts.get(a))
                .cloned()
                .unwrap_or_else(|| vec![None; usize::from(LEVELS)]);
            for over in num.elements().filter(|e| e.is(W, "lvlOverride")) {
                levels_of(over, &mut levels);
            }
            nums.insert(id, levels);
        }
        Self { nums }
    }

    fn level(&self, num: u32, level: u8) -> Option<&Level> {
        self.nums.get(&num)?.get(usize::from(level))?.as_ref()
    }
}

/// What a list's level shows, as the document's list: a bullet, or a number in the nearest of
/// the document's formats. One that is its level's own (`•` at the first) is left out.
fn list_of(level: u8, found: Option<&Level>) -> ParagraphList {
    use NumberingFormat as F;
    let Some(found) = found else {
        return ParagraphList::Bullet {
            level,
            bullet: None,
        };
    };
    if found.format == "bullet" || found.format == "none" {
        let bullet = found
            .text
            .chars()
            .next()
            .map(|c| bullet_char(c, found.font.as_deref()))
            .filter(|c| !c.is_control() && !c.is_whitespace())
            .map(String::from)
            .filter(|b| *b != label::bullet_of(level, None));
        return ParagraphList::Bullet { level, bullet };
    }
    // How the level's own number is written: `%2.`, `%2)` or `(%2)`.
    let own = format!("%{}", level + 1);
    let at = found
        .text
        .find(&own)
        .or_else(|| found.text.rfind('%'))
        .unwrap_or(0);
    let before = found.text[..at].ends_with('(');
    let after = found.text[at..]
        .chars()
        .skip(2)
        .find(|c| !c.is_ascii_digit())
        .unwrap_or('.');
    let (paren, parens) = (after == ')', before && after == ')');
    let format = match found.format.as_str() {
        "lowerLetter" if parens => F::LowerParens,
        "lowerLetter" if paren => F::LowerParen,
        "lowerLetter" => F::Lower,
        "upperLetter" if paren => F::UpperParen,
        "upperLetter" => F::Upper,
        "lowerRoman" if paren => F::LowerRomanParen,
        "lowerRoman" => F::LowerRoman,
        "upperRoman" if paren => F::UpperRomanParen,
        "upperRoman" => F::UpperRoman,
        _ if parens => F::DecimalParens,
        _ if paren => F::DecimalParen,
        _ => F::Decimal,
    };
    ParagraphList::Number {
        level,
        format: (format != label::format_of(level, None)).then_some(format),
    }
}

/// The characters of the symbol fonts that bullets are written in (Word's, and those
/// `LibreOffice` writes for Unicode's), by font and code, as the Unicode characters they show.
const SYMBOLS: [(&str, u32, char); 12] = [
    ("symbol", 0xB7, '•'),
    ("wingdings", 0xA7, '▪'),
    ("wingdings", 0x6E, '■'),
    ("wingdings", 0x75, '◆'),
    ("wingdings", 0x76, '❖'),
    ("wingdings", 0xD8, '➢'),
    ("wingdings", 0xFC, '✓'),
    ("wingdings", 0xAB, '★'),
    ("wingdings", 0x71, '□'),
    ("wingdings", 0xA8, '□'),
    ("wingdings 2", 0x81, '○'),
    ("wingdings 2", 0x97, '●'),
];

/// A bullet as Unicode: Word's own bullets are characters of its symbol fonts (in Unicode's
/// private area, or `o` in Courier New), read as the characters they look like; one not known
/// is read as `•`.
fn bullet_char(c: char, font: Option<&str>) -> char {
    let font = font.map(str::to_ascii_lowercase).unwrap_or_default();
    let symbol_font = ["symbol", "wingdings", "webdings"]
        .iter()
        .any(|s| font.starts_with(s));
    let code = u32::from(c);
    let low = if (0xF000..=0xF0FF).contains(&code) {
        code - 0xF000
    } else if symbol_font && code <= 0xFF {
        code
    } else {
        return if c == 'o' && font == "courier new" {
            '○'
        } else {
            c
        };
    };
    SYMBOLS
        .iter()
        .find(|(name, at, _)| *name == font && *at == low)
        .map_or('•', |(_, _, shown)| *shown)
}

/// How one of the document's styles looks, every part of it a value: to compare a file's
/// style with.
#[derive(Debug, Clone, PartialEq)]
#[allow(clippy::struct_excessive_bools)] // A style's every mark, as `Marks` has them.
struct Look {
    font: String,
    size: f64,
    color: String,
    bold: bool,
    italic: bool,
    underline: bool,
    strike: bool,
    align: ParagraphAlign,
    before: f64,
    after: f64,
    line: f64,
    left: f64,
    right: f64,
    first: f64,
}

impl Look {
    fn of(style: &DocStyle) -> Self {
        Self {
            font: style.font.clone(),
            size: style.size,
            color: style.color.to_ascii_uppercase(),
            bold: style.bold.unwrap_or(false),
            italic: style.italic.unwrap_or(false),
            underline: false,
            strike: false,
            align: style.align.unwrap_or(ParagraphAlign::Left),
            before: style.space_before,
            after: style.space_after,
            line: style.line_spacing,
            left: style.indent_left.unwrap_or(0.0),
            right: style.indent_right.unwrap_or(0.0),
            first: 0.0,
        }
    }

    /// A file's style, as it looks: what it sets, else what Word takes when nothing is set
    /// (Times New Roman 10, black, single spacing).
    fn from(run: &RunProps, para: &ParagraphProps) -> Self {
        Self {
            font: run
                .font
                .clone()
                .unwrap_or_else(|| "Times New Roman".to_owned()),
            size: run.size.unwrap_or(10.0),
            color: run.color.clone().unwrap_or_else(|| "#000000".to_owned()),
            bold: run.bold.unwrap_or(false),
            italic: run.italic.unwrap_or(false),
            underline: run.underline.unwrap_or(false),
            strike: run.strike.unwrap_or(false),
            align: para.align.unwrap_or(ParagraphAlign::Left),
            before: para.before.unwrap_or(0.0),
            after: para.after.unwrap_or(0.0),
            line: para.line.unwrap_or(1.0),
            left: para.left.unwrap_or(0.0),
            right: para.right.unwrap_or(0.0),
            first: para.first.unwrap_or(0.0),
        }
    }
}

/// Whether two lengths are written as the same in a unit of Word's.
fn same(a: f64, b: f64, unit: f64) -> bool {
    units(a, unit) == units(b, unit)
}

/// `value`, where it is not what the document's style gives already.
fn unless<T: PartialEq>(value: T, ours: &T) -> Option<T> {
    (value != *ours).then_some(value)
}

fn unless_length(value: f64, ours: f64, unit: f64) -> Option<f64> {
    (!same(value, ours, unit)).then_some(value)
}

struct Reader {
    styles: Styles,
    numbering: Numbering,
    ours: Vec<DocStyle>,
    paragraphs: Vec<Paragraph>,
    left_out: DocxLeftOut,
    /// The fields open, each whether its instructions are being read (not shown).
    fields: Vec<bool>,
    /// Each paragraph's style in the file, and whether it has no space beside the paragraphs
    /// of that style.
    contexts: Vec<(Option<String>, bool)>,
}

/// A run's text and marks, as it is read.
struct Building<'a> {
    runs: Vec<Run>,
    boxes: Vec<&'a Element>,
}

impl Reader {
    /// The paragraphs of a body, a table's cell or a text box, in order.
    fn blocks(&mut self, parent: &Element) {
        for e in parent.elements() {
            if e.ns == MC && e.name == "AlternateContent" {
                if let Some(choice) = e.child(MC, "Choice") {
                    self.blocks(choice);
                }
                continue;
            }
            if e.ns != W {
                continue;
            }
            match e.name.as_str() {
                "p" => self.paragraph(e),
                "tbl" => {
                    self.left_out.tables += 1;
                    for row in e.elements().filter(|r| r.is(W, "tr")) {
                        for cell in row.elements().filter(|c| c.is(W, "tc")) {
                            self.blocks(cell);
                        }
                    }
                }
                "sdt" => {
                    if let Some(content) = e.child(W, "sdtContent") {
                        self.blocks(content);
                    }
                }
                "customXml" | "ins" | "moveTo" => self.blocks(e),
                "del" | "moveFrom" => self.left_out.tracked_changes += 1,
                "sectPr" => self.section(e),
                _ => {}
            }
        }
    }

    /// Takes out the space between paragraphs of a style that has none between its own (as
    /// Word's List Paragraph), where the paragraph next to one is of its style.
    fn contextual_spacing(&mut self) {
        for i in 0..self.paragraphs.len() {
            let (style, contextual) = &self.contexts[i];
            if !contextual {
                continue;
            }
            let same = |j: Option<usize>| {
                j.and_then(|j| self.contexts.get(j))
                    .is_some_and(|(other, _)| other == style)
            };
            let (before, after) = (same(i.checked_sub(1)), same(Some(i + 1)));
            let paragraph = &mut self.paragraphs[i];
            let ours = self
                .ours
                .iter()
                .find(|s| s.name == paragraph.style)
                .expect("one of the document's styles");
            if before && paragraph.space_before.unwrap_or(ours.space_before) != 0.0 {
                paragraph.space_before = Some(0.0);
            }
            if after && paragraph.space_after.unwrap_or(ours.space_after) != 0.0 {
                paragraph.space_after = Some(0.0);
            }
        }
    }

    fn section(&mut self, section: &Element) {
        let parts = section
            .elements()
            .filter(|e| e.is(W, "headerReference") || e.is(W, "footerReference"))
            .count();
        self.left_out.headers_and_footers += u32::try_from(parts).unwrap_or(u32::MAX);
    }

    fn paragraph(&mut self, p: &Element) {
        let ppr = p.child(W, "pPr");
        let direct = ppr.map(paragraph_props).unwrap_or_default();
        let style_id = ppr.and_then(|ppr| ppr.child(W, "pStyle")).and_then(val);
        if let Some(section) = ppr.and_then(|ppr| ppr.child(W, "sectPr")) {
            self.left_out.breaks += 1;
            self.section(section);
        }
        if ppr
            .and_then(|ppr| ppr.child(W, "pageBreakBefore"))
            .is_some_and(on)
        {
            self.left_out.breaks += 1;
        }
        let (style_run, style_para) = self.styles.paragraph_style(style_id);
        let (name, kept) = self.styles.ours(style_id);
        if !kept {
            self.left_out.styles += 1;
        }
        let ours = self
            .ours
            .iter()
            .find(|s| s.name == name)
            .expect("one of the document's styles");
        let our_look = Look::of(ours);
        let look = Look::from(&style_run, &style_para);

        let mut paragraph = Paragraph::new(String::new(), name.to_owned());
        // Its list: its own, or its style's.
        let num = direct.num.or(style_para.num).filter(|n| *n != 0);
        let level = direct.level.or(style_para.level).unwrap_or(0);
        let mut level_para = ParagraphProps::default();
        if let Some(num) = num {
            let found = self.numbering.level(num, level);
            if let Some(found) = found {
                level_para = found.para.clone();
            }
            paragraph.list = Some(list_of(level, found));
        }
        paragraph.align = direct.align.or_else(|| unless(look.align, &our_look.align));
        paragraph.space_before = direct
            .before
            .or_else(|| unless_length(look.before, our_look.before, TWIPS));
        paragraph.space_after = direct
            .after
            .or_else(|| unless_length(look.after, our_look.after, TWIPS));
        paragraph.line_spacing = direct
            .line
            .or_else(|| unless_length(look.line, our_look.line, LINES));
        paragraph.indent_right = direct
            .right
            .or(level_para.right)
            .or_else(|| unless_length(look.right, our_look.right, TWIPS));
        if paragraph.list.is_some() {
            // A list paragraph is where its level puts it, unless it sets otherwise
            // (DOCS-MODEL-003): 36 points a level, hanging 18.
            let at = 36.0 * f64::from(level + 1);
            paragraph.indent_left = direct
                .left
                .or_else(|| unless_length(level_para.left.unwrap_or(look.left), at, TWIPS));
            paragraph.indent_first = direct
                .first
                .or_else(|| unless_length(level_para.first.unwrap_or(look.first), -18.0, TWIPS));
        } else {
            paragraph.indent_left = direct
                .left
                .or_else(|| unless_length(look.left, our_look.left, TWIPS));
            paragraph.indent_first = direct
                .first
                .or_else(|| unless_length(look.first, our_look.first, TWIPS));
        }

        let mut building = Building {
            runs: Vec::new(),
            boxes: Vec::new(),
        };
        let base = Marks {
            bold: unless(look.bold, &our_look.bold),
            italic: unless(look.italic, &our_look.italic),
            underline: unless(look.underline, &our_look.underline),
            strike: unless(look.strike, &our_look.strike),
            font: (!look.font.eq_ignore_ascii_case(&our_look.font)).then(|| look.font.clone()),
            size: unless_length(look.size, our_look.size, HALF_POINTS),
            color: unless(look.color.clone(), &our_look.color),
            script: style_run.script.flatten(),
            highlight: style_run.highlight.clone().flatten(),
            ..Marks::default()
        };
        self.content(p, &base, &mut building);
        text::normalize(&mut building.runs);
        paragraph.runs = building.runs;
        self.paragraphs.push(paragraph);
        self.contexts.push((
            style_id
                .or(self.styles.default_paragraph.as_deref())
                .map(str::to_owned),
            direct.contextual.or(style_para.contextual).unwrap_or(false),
        ));
        for text_box in building.boxes {
            self.left_out.text_boxes += 1;
            self.blocks(text_box);
        }
    }

    /// What is in a paragraph, or in what holds runs in it (a link, an insertion, a field).
    fn content<'a>(&mut self, parent: &'a Element, base: &Marks, building: &mut Building<'a>) {
        for e in parent.elements() {
            if e.ns == MC && e.name == "AlternateContent" {
                if let Some(choice) = e.child(MC, "Choice") {
                    self.content(choice, base, building);
                }
                continue;
            }
            if e.ns == MATH {
                if e.name == "oMath" || e.name == "oMathPara" {
                    self.left_out.equations += 1;
                }
                continue;
            }
            if e.ns != W {
                continue;
            }
            match e.name.as_str() {
                "pPr" | "rPr" | "sdtPr" | "sdtEndPr" => {}
                "r" => self.run(e, base, building),
                "del" | "moveFrom" => self.left_out.tracked_changes += 1,
                "ins" | "moveTo" => {
                    self.left_out.tracked_changes += 1;
                    self.content(e, base, building);
                }
                "hyperlink" => {
                    self.left_out.links += 1;
                    self.content(e, base, building);
                }
                "sdt" => {
                    if let Some(inner) = e.child(W, "sdtContent") {
                        self.content(inner, base, building);
                    }
                }
                _ => self.content(e, base, building),
            }
        }
    }

    fn run<'a>(&mut self, r: &'a Element, base: &Marks, building: &mut Building<'a>) {
        let mut props = RunProps::default();
        let rpr = r.child(W, "rPr");
        if let Some(style) = rpr.and_then(|rpr| rpr.child(W, "rStyle")).and_then(val) {
            props = self.styles.character_style(style);
        }
        if let Some(rpr) = rpr {
            props.under(&run_props(rpr, &self.styles.theme));
        }
        if props.hidden == Some(true) {
            return;
        }
        let marks = Marks {
            bold: props.bold.or(base.bold),
            italic: props.italic.or(base.italic),
            underline: props.underline.or(base.underline),
            strike: props.strike.or(base.strike),
            script: props.script.unwrap_or(base.script),
            font: props.font.or_else(|| base.font.clone()),
            size: props.size.or(base.size),
            color: props.color.or_else(|| base.color.clone()),
            highlight: props.highlight.unwrap_or_else(|| base.highlight.clone()),
            ..Marks::default()
        };
        let mut text = String::new();
        self.run_content(r, &mut text, building);
        if !text.is_empty() {
            building.runs.push(Run { text, marks });
        }
    }

    fn run_content<'a>(
        &mut self,
        parent: &'a Element,
        text: &mut String,
        building: &mut Building<'a>,
    ) {
        for e in parent.elements() {
            if e.ns == MC && e.name == "AlternateContent" {
                if let Some(choice) = e.child(MC, "Choice") {
                    self.run_content(choice, text, building);
                }
                continue;
            }
            if e.ns != W {
                continue;
            }
            let shown = !self.fields.iter().any(|instructions| *instructions);
            match e.name.as_str() {
                "t" if shown => {
                    for node in &e.children {
                        if let Node::Text(t) = node {
                            text.extend(t.chars().map(|c| match c {
                                '\t' | '\n' | '\r' => ' ',
                                c => c,
                            }));
                        }
                    }
                }
                "tab" | "ptab" | "cr" if shown => text.push(' '),
                "br" if shown => match e.attr(W, "type") {
                    Some("page" | "column") => self.left_out.breaks += 1,
                    _ => text.push(' '),
                },
                "noBreakHyphen" if shown => text.push('-'),
                "sym" if shown => {
                    let c = e
                        .attr(W, "char")
                        .and_then(|h| u32::from_str_radix(h, 16).ok())
                        .and_then(char::from_u32)
                        .map(|c| bullet_char(c, e.attr(W, "font")));
                    if let Some(c) = c.filter(|c| !c.is_control()) {
                        text.push(c);
                    }
                }
                "fldChar" => match e.attr(W, "fldCharType") {
                    Some("begin") => self.fields.push(true),
                    Some("separate") => {
                        if let Some(last) = self.fields.last_mut() {
                            *last = false;
                        }
                    }
                    Some("end") => {
                        self.fields.pop();
                    }
                    _ => {}
                },
                "drawing" | "pict" | "object" => {
                    let boxes = text_boxes(e);
                    if boxes.is_empty() {
                        self.left_out.pictures += 1;
                    } else {
                        building.boxes.extend(boxes);
                    }
                }
                "footnoteReference" | "endnoteReference" => self.left_out.notes += 1,
                "commentReference" => self.left_out.comments += 1,
                "ruby" => {
                    if let Some(base) = e.child(W, "rubyBase") {
                        self.run_content(base, text, building);
                    }
                }
                _ => {}
            }
        }
    }
}

/// The text boxes in a drawing: their content, each once (a drawing's fallback for older apps
/// is not read).
fn text_boxes(drawing: &Element) -> Vec<&Element> {
    let mut found = Vec::new();
    let mut stack = vec![drawing];
    while let Some(e) = stack.pop() {
        if e.is(W, "txbxContent") {
            found.push(e);
            continue;
        }
        if e.ns == MC && e.name == "AlternateContent" {
            if let Some(choice) = e.child(MC, "Choice") {
                stack.push(choice);
            }
            continue;
        }
        stack.extend(e.elements().collect::<Vec<_>>().into_iter().rev());
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ooxml::zip;

    fn docx(parts: &[(&str, &str)]) -> Vec<u8> {
        let mut out = zip::Writer::default();
        for (name, text) in parts {
            out.add(name, text.as_bytes());
        }
        out.finish()
    }

    #[test]
    fn a_zip_without_a_document_is_refused() {
        let error = read(&docx(&[("[Content_Types].xml", "<Types/>")])).unwrap_err();
        assert_eq!(error.code(), "invalid_docx");
        assert!(error.to_string().contains("no document part"), "{error}");
    }

    #[test]
    fn a_document_found_where_its_relationships_say_without_styles_is_word_s_defaults() {
        let read = read(&docx(&[
            (
                "_rels/.rels",
                r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r" Type="http://purl.oclc.org/ooxml/officeDocument/relationships/officeDocument" Target="/main/doc.xml"/></Relationships>"#,
            ),
            (
                "main/doc.xml",
                r#"<d:document xmlns:d="http://purl.oclc.org/ooxml/wordprocessingml/main"><d:body><d:p><d:r><d:t>Strict</d:t></d:r></d:p><d:p/></d:body></d:document>"#,
            ),
        ]))
        .unwrap();
        // With no styles, Word's text is Times New Roman 10, single spaced, nothing after.
        let p = &read.doc.paragraphs().next().unwrap();
        assert_eq!(p.runs[0].text, "Strict");
        assert_eq!(p.runs[0].marks.font.as_deref(), Some("Times New Roman"));
        assert_eq!(p.runs[0].marks.size, Some(10.0));
        assert_eq!(p.line_spacing, Some(1.0));
        assert_eq!(p.space_after, Some(0.0));
        assert_eq!(read.doc.blocks.len(), 2);
        assert_eq!(read.doc.page, LETTER);
    }

    #[test]
    fn word_s_bullets_in_its_symbol_fonts_are_read_as_what_they_show() {
        assert_eq!(bullet_char('\u{F0B7}', Some("Symbol")), '•');
        assert_eq!(bullet_char('o', Some("Courier New")), '○');
        assert_eq!(bullet_char('\u{F0A7}', Some("Wingdings")), '▪');
        assert_eq!(bullet_char('\u{F0D8}', Some("Wingdings")), '➢');
        assert_eq!(bullet_char('\u{F0FC}', Some("Wingdings")), '✓');
        assert_eq!(bullet_char('\u{F081}', Some("Wingdings 2")), '○');
        assert_eq!(
            bullet_char('\u{F0E0}', Some("Wingdings")),
            '•',
            "one not known"
        );
        assert_eq!(bullet_char('–', None), '–');
    }
}
