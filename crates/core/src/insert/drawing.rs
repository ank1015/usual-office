use serde::{Deserialize, Serialize};

use crate::format::normalize_color;
use crate::structure::{Move, Shift};
use crate::{CellRef, ChartAnchor, Error, MAX_COLS, MAX_INPUT_LEN, MAX_ROWS, Range, Workbook};

use super::{arm_id, sized, unknown};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(deny_unknown_fields)]
pub struct Drawing {
    pub id: String,
    pub placement: DrawingPlacement,
    pub content: DrawingContent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum DrawingPlacement {
    InCell {
        cell: CellRef,
    },
    OverCells {
        anchor: ChartAnchor,
        width: u32,
        height: u32,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum DrawingContent {
    Picture {
        format: ImageFormat,
        bytes: Vec<u8>,
        #[serde(default, skip_serializing_if = "String::is_empty")]
        #[cfg_attr(feature = "tsify", tsify(optional))]
        alt_text: String,
    },
    Shape {
        shape: String,
        #[serde(default, skip_serializing_if = "String::is_empty")]
        #[cfg_attr(feature = "tsify", tsify(optional))]
        text: String,
        #[serde(default, skip_serializing_if = "DrawingStyle::is_default")]
        #[cfg_attr(feature = "tsify", tsify(optional))]
        style: DrawingStyle,
    },
    TextBox {
        text: String,
        #[serde(default, skip_serializing_if = "DrawingStyle::is_default")]
        #[cfg_attr(feature = "tsify", tsify(optional))]
        style: DrawingStyle,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub enum ImageFormat {
    Png,
    Jpeg,
    Gif,
    Webp,
    Bmp,
    Tiff,
    Ico,
}

impl ImageFormat {
    fn accepts(self, data: &[u8]) -> bool {
        let starts = |header: &[u8]| data.len() > header.len() && data.starts_with(header);
        match self {
            Self::Png => starts(b"\x89PNG\r\n\x1a\n"),
            Self::Jpeg => starts(b"\xff\xd8\xff"),
            Self::Gif => starts(b"GIF87a") || starts(b"GIF89a"),
            Self::Webp => starts(b"RIFF") && data.get(8..12) == Some(b"WEBP"),
            Self::Bmp => starts(b"BM"),
            Self::Tiff => starts(b"II*\0") || starts(b"MM\0*"),
            Self::Ico => starts(b"\0\0\x01\0"),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DrawingStyle {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub fill: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub stroke: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub text_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub font: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub font_size: Option<f64>,
}

impl DrawingStyle {
    fn is_default(&self) -> bool {
        self == &Self::default()
    }

    fn normalize(&mut self) -> Result<(), Error> {
        for color in [&mut self.fill, &mut self.stroke, &mut self.text_color]
            .into_iter()
            .flatten()
        {
            normalize_color(color)?;
        }
        if self.font_size.is_some_and(|n| !(1.0..=400.0).contains(&n))
            || self
                .font
                .as_ref()
                .is_some_and(|font| font.is_empty() || font.chars().count() > 100)
        {
            return Err(Error::InvalidFormat(
                "the drawing's font or size is invalid",
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
pub struct ShapePreset {
    pub group: String,
    pub name: String,
}

const SHAPES: &[(&str, &[&str])] = &[
    (
        "Lines",
        &[
            "Line",
            "Arrow",
            "Double Arrow",
            "Elbow Connector",
            "Elbow Arrow Connector",
            "Elbow Double-Arrow Connector",
            "Curved Connector",
            "Curved Arrow Connector",
            "Curved Double-Arrow Connector",
        ],
    ),
    (
        "Rectangles",
        &[
            "Rectangle",
            "Rounded Rectangle",
            "Snip Single Corner Rectangle",
            "Snip Same Side Corner Rectangle",
            "Snip Diagonal Corner Rectangle",
            "Snip and Round Single Corner Rectangle",
            "Round Single Corner Rectangle",
            "Round Same Side Corner Rectangle",
            "Round Diagonal Corner Rectangle",
        ],
    ),
    (
        "Basic Shapes",
        &[
            "Text Box",
            "Oval",
            "Isosceles Triangle",
            "Right Triangle",
            "Parallelogram",
            "Trapezoid",
            "Diamond",
            "Pentagon",
            "Hexagon",
            "Heptagon",
            "Octagon",
            "Decagon",
            "Dodecagon",
            "Pie",
            "Chord",
            "Teardrop",
            "Frame",
            "Half Frame",
            "L-Shape",
            "Diagonal Stripe",
            "Cross",
            "Plaque",
            "Can",
            "Cube",
            "Bevel",
            "Donut",
            "\"No\" Symbol",
            "Block Arc",
            "Folded Corner",
            "Smiley Face",
            "Heart",
            "Lightning Bolt",
            "Sun",
            "Moon",
            "Cloud",
            "Arc",
            "Double Bracket",
            "Double Brace",
            "Left Bracket",
            "Right Bracket",
            "Left Brace",
            "Right Brace",
        ],
    ),
    (
        "Block Arrows",
        &[
            "Right Arrow",
            "Left Arrow",
            "Up Arrow",
            "Down Arrow",
            "Left-Right Arrow",
            "Up-Down Arrow",
            "Quad Arrow",
            "Left-Right-Up Arrow",
            "Bent Arrow",
            "U-Turn Arrow",
            "Left-Up Arrow",
            "Bent-Up Arrow",
            "Curved Right Arrow",
            "Curved Left Arrow",
            "Curved Up Arrow",
            "Curved Down Arrow",
            "Striped Right Arrow",
            "Notched Right Arrow",
            "Chevron",
            "Right Arrow Callout",
            "Down Arrow Callout",
            "Left Arrow Callout",
            "Up Arrow Callout",
            "Left-Right Arrow Callout",
            "Quad Arrow Callout",
            "Circular Arrow",
        ],
    ),
    (
        "Equation Shapes",
        &[
            "Plus",
            "Minus",
            "Multiply",
            "Division",
            "Equal",
            "Not Equal",
        ],
    ),
    (
        "Flowchart",
        &[
            "Flowchart: Process",
            "Flowchart: Alternate Process",
            "Flowchart: Decision",
            "Flowchart: Data",
            "Flowchart: Predefined Process",
            "Flowchart: Internal Storage",
            "Flowchart: Document",
            "Flowchart: Multidocument",
            "Flowchart: Terminator",
            "Flowchart: Preparation",
            "Flowchart: Manual Input",
            "Flowchart: Manual Operation",
            "Flowchart: Connector",
            "Flowchart: Off-page Connector",
            "Flowchart: Card",
            "Flowchart: Punched Tape",
            "Flowchart: Summing Junction",
            "Flowchart: Or",
            "Flowchart: Collate",
            "Flowchart: Sort",
            "Flowchart: Extract",
            "Flowchart: Merge",
            "Flowchart: Stored Data",
            "Flowchart: Delay",
            "Flowchart: Sequential Access Storage",
            "Flowchart: Magnetic Disk",
            "Flowchart: Direct Access Storage",
            "Flowchart: Display",
        ],
    ),
    (
        "Stars and Banners",
        &[
            "Explosion 1",
            "Explosion 2",
            "4 Point Star",
            "Star",
            "6 Point Star",
            "7 Point Star",
            "8 Point Star",
            "10 Point Star",
            "12 Point Star",
            "16 Point Star",
            "24 Point Star",
            "32 Point Star",
            "Up Ribbon",
            "Down Ribbon",
            "Curved Up Ribbon",
            "Curved Down Ribbon",
            "Vertical Scroll",
            "Horizontal Scroll",
            "Wave",
            "Double Wave",
        ],
    ),
    (
        "Callouts",
        &[
            "Rectangular Callout",
            "Rounded Rectangular Callout",
            "Oval Callout",
            "Cloud Callout",
            "Line Callout 1 (No Border)",
            "Line Callout 2 (No Border)",
            "Line Callout 3 (No Border)",
            "Line Callout 1 (Accent Bar)",
            "Line Callout 2 (Accent Bar)",
            "Line Callout 3 (Accent Bar)",
            "Line Callout 1",
            "Line Callout 2",
            "Line Callout 3",
            "Line Callout 1 (Border and Accent Bar)",
            "Line Callout 2 (Border and Accent Bar)",
            "Line Callout 3 (Border and Accent Bar)",
        ],
    ),
];

/// Shape presets grouped in gallery order.
pub fn shape_catalog() -> Vec<ShapePreset> {
    SHAPES
        .iter()
        .flat_map(|(group, shapes)| {
            shapes.iter().map(move |name| ShapePreset {
                group: (*group).into(),
                name: (*name).into(),
            })
        })
        .collect()
}

fn short(text: &str) -> Result<(), Error> {
    let len = text.chars().count();
    if len > MAX_INPUT_LEN {
        Err(Error::InputTooLong { len })
    } else {
        Ok(())
    }
}

impl Drawing {
    fn normalize(&mut self, bounds: Range) -> Result<(), Error> {
        match self.placement {
            DrawingPlacement::InCell { cell } => {
                if !bounds.has(cell) {
                    return Err(Error::Bounds("a picture must be in a cell on the sheet"));
                }
                if !matches!(self.content, DrawingContent::Picture { .. }) {
                    return Err(Error::InvalidFormat(
                        "only a picture can be placed in a cell",
                    ));
                }
            }
            DrawingPlacement::OverCells {
                anchor,
                width,
                height,
            } => check_anchor(bounds, anchor, width, height)?,
        }
        match &mut self.content {
            DrawingContent::Picture {
                format,
                bytes,
                alt_text,
            } => {
                if bytes.len() > 4 * 1024 * 1024 || !format.accepts(bytes) {
                    return Err(Error::InvalidFormat(
                        "a picture must match its image format and fit in 4 MiB",
                    ));
                }
                short(alt_text)
            }
            DrawingContent::Shape { shape, text, style } => {
                if !SHAPES
                    .iter()
                    .any(|(_, names)| names.contains(&shape.as_str()))
                {
                    return Err(Error::InvalidFormat("unknown drawing shape"));
                }
                short(text)?;
                style.normalize()
            }
            DrawingContent::TextBox { text, style } => {
                short(text)?;
                style.normalize()
            }
        }
    }

    pub(super) fn moved(mut self, change: Move) -> Option<Self> {
        match &mut self.placement {
            DrawingPlacement::InCell { cell } => *cell = change.cell(*cell)?,
            DrawingPlacement::OverCells { anchor, .. } => shift_anchor(anchor, change),
        }
        Some(self)
    }

    pub(super) fn clip(&mut self, bounds: Range) -> bool {
        match &mut self.placement {
            DrawingPlacement::InCell { cell } => bounds.has(*cell),
            DrawingPlacement::OverCells { anchor, .. } => {
                clamp_anchor(anchor, bounds);
                true
            }
        }
    }
}

pub(super) fn check_anchor(
    bounds: Range,
    anchor: ChartAnchor,
    width: u32,
    height: u32,
) -> Result<(), Error> {
    if !bounds.has(CellRef {
        row: anchor.row,
        col: anchor.col,
    }) || !sized(width, height)
        || anchor.dx > 10_000
        || anchor.dy > 10_000
    {
        return Err(Error::Bounds(
            "the floating object's anchor or size is out of bounds",
        ));
    }
    Ok(())
}

pub(super) fn shift_anchor(anchor: &mut ChartAnchor, change: Move) {
    let at = CellRef {
        row: anchor.row,
        col: anchor.col,
    };
    let moved = change.cell(at).unwrap_or_else(|| {
        let i = match change.shift {
            Shift::Delete { start, .. } => start,
            Shift::Insert { .. } if change.columns => MAX_COLS - 1,
            Shift::Insert { .. } => MAX_ROWS - 1,
        };
        if change.columns {
            CellRef { col: i, ..at }
        } else {
            CellRef { row: i, ..at }
        }
    });
    anchor.row = moved.row;
    anchor.col = moved.col;
}

pub(super) fn clamp_anchor(anchor: &mut ChartAnchor, bounds: Range) {
    anchor.row = anchor.row.min(bounds.end_row);
    anchor.col = anchor.col.min(bounds.end_col);
}

impl Workbook {
    pub(super) fn set_drawing(&mut self, id: &str, mut drawing: Drawing) -> Result<(), Error> {
        let index = self.sheet_index(id)?;
        arm_id(
            &drawing.id,
            "drawing",
            self.sheets.iter().enumerate().any(|(i, sheet)| {
                i != index
                    && sheet
                        .objects
                        .insert
                        .drawings
                        .iter()
                        .any(|found| found.id == drawing.id)
            }),
        )?;
        drawing.normalize(self.sheets[index].bounds())?;
        let drawings = &mut self.sheets[index].objects.insert.drawings;
        if let Some(cell) = drawn_cell(&drawing)
            && drawings
                .iter()
                .any(|item| item.id != drawing.id && drawn_cell(item) == Some(cell))
        {
            return Err(Error::InvalidFormat("a cell already has a picture"));
        }
        if let Some(existing) = drawings.iter_mut().find(|item| item.id == drawing.id) {
            *existing = drawing;
        } else {
            drawings.push(drawing);
        }
        Ok(())
    }

    pub(super) fn remove_drawing(&mut self, sheet: &str, id: &str) -> Result<(), Error> {
        let items = &mut self.sheet_mut(sheet)?.objects.insert.drawings;
        let index = items
            .iter()
            .position(|item| item.id == id)
            .ok_or_else(|| unknown("drawing", id))?;
        items.remove(index);
        Ok(())
    }

    /// The sheet's drawings ordered bottom to top.
    ///
    /// # Errors
    ///
    /// If no sheet has this ID.
    pub fn drawings(&self, sheet: &str) -> Result<Vec<Drawing>, Error> {
        Ok(self.sheet(sheet)?.objects.insert.drawings.clone())
    }
}

pub(super) fn drawn_cell(drawing: &Drawing) -> Option<CellRef> {
    match drawing.placement {
        DrawingPlacement::InCell { cell } => Some(cell),
        DrawingPlacement::OverCells { .. } => None,
    }
}
