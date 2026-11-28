use serde::{Deserialize, Serialize};

use crate::{Change, Error, FormatPatch, NumberFormat, NumberFormatKind, numfmt};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub enum HomeNumberFormat {
    ShortDate,
    LongDate,
    Comma,
    Fraction,
    AccountingDollar,
    AccountingPound,
    AccountingEuro,
    AccountingYuan,
    AccountingFranc,
    Zip,
    ZipPlusFour,
    Phone,
    SocialSecurity,
}

/// The ordinary workbook number format used by this preset.
pub fn home_number_format(preset: HomeNumberFormat) -> NumberFormat {
    use HomeNumberFormat as P;
    use NumberFormatKind as K;
    let symbol = match preset {
        P::AccountingDollar => "$",
        P::AccountingPound => "£",
        P::AccountingEuro => "€",
        P::AccountingYuan => "¥",
        P::AccountingFranc => "CHF",
        _ => "",
    };
    if !symbol.is_empty() {
        return NumberFormat {
            kind: K::Accounting,
            pattern: (symbol != "$").then(|| {
                numfmt::default_pattern(K::Accounting)
                    .unwrap_or_default()
                    .replace('$', symbol)
            }),
        };
    }
    let pattern = match preset {
        P::ShortDate => "M/d/yyyy",
        P::LongDate => "dddd, mmmm d, yyyy",
        P::Comma => r#"_(* #,##0.00_);_(* \(#,##0.00\);_(* "-"??_);_(@_)"#,
        P::Fraction => "# ?/?",
        P::Zip => "00000",
        P::ZipPlusFour => "00000-0000",
        P::Phone => r#""("000") "000-0000"#,
        P::SocialSecurity => "000-00-0000",
        _ => unreachable!("handled the accounting formats above"),
    };
    NumberFormat {
        kind: if matches!(preset, P::ShortDate | P::LongDate) {
            K::Date
        } else {
            K::Custom
        },
        pattern: Some(pattern.into()),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub enum TableStyleFamily {
    Light,
    Medium,
    Dark,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(deny_unknown_fields)]
pub struct TableStylePreset {
    pub family: TableStyleFamily,
    pub index: u8,
}

impl TableStylePreset {
    fn limit(family: TableStyleFamily) -> u8 {
        match family {
            TableStyleFamily::Light => 21,
            TableStyleFamily::Medium => 28,
            TableStyleFamily::Dark => 11,
        }
    }

    pub(crate) fn check(self) -> Result<(), Error> {
        if (1..=Self::limit(self.family)).contains(&self.index) {
            Ok(())
        } else {
            Err(Error::InvalidTable(
                "the table style number is outside its family",
            ))
        }
    }
}

/// Table styles in gallery order.
pub fn table_style_catalog() -> Vec<TableStylePreset> {
    [
        TableStyleFamily::Light,
        TableStyleFamily::Medium,
        TableStyleFamily::Dark,
    ]
    .into_iter()
    .flat_map(|family| {
        (1..=TableStylePreset::limit(family)).map(move |index| TableStylePreset { family, index })
    })
    .collect()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
pub struct ThemeColor {
    pub name: String,
    pub color: String,
    pub shades: Vec<String>,
}

const THEME: [(&str, &str, [i32; 5]); 10] = [
    ("White, Background 1", "#ffffff", [-5, -15, -25, -35, -50]),
    ("Black, Text 1", "#000000", [50, 35, 25, 15, 5]),
    (
        "Light Gray, Background 2",
        "#e7e6e6",
        [-10, -25, -50, -75, -90],
    ),
    ("Blue Gray, Text 2", "#44546a", [80, 60, 40, -25, -50]),
    ("Blue, Accent 1", "#4472c4", [80, 60, 40, -25, -50]),
    ("Orange, Accent 2", "#ed7d31", [80, 60, 40, -25, -50]),
    ("Gray, Accent 3", "#a5a5a5", [80, 60, 40, -25, -50]),
    ("Gold, Accent 4", "#ffc000", [80, 60, 40, -25, -50]),
    ("Blue, Accent 5", "#5b9bd5", [80, 60, 40, -25, -50]),
    ("Green, Accent 6", "#70ad47", [80, 60, 40, -25, -50]),
];

/// Colors of the default workbook theme, with their lighter and darker choices.
pub fn theme_colors() -> Vec<ThemeColor> {
    THEME
        .into_iter()
        .map(|(name, color, shades)| {
            let base = rgb(color);
            ThemeColor {
                name: name.into(),
                color: color.into(),
                shades: shades
                    .into_iter()
                    .map(|shade| {
                        let to = if shade < 0 { [0; 3] } else { [255; 3] };
                        mix_color(base, to, f64::from(shade.abs()) / 100.0)
                    })
                    .collect(),
            }
        })
        .collect()
}

pub(super) fn rgb(color: &str) -> [u8; 3] {
    [1, 3, 5].map(|i| u8::from_str_radix(&color[i..i + 2], 16).expect("normalized color"))
}

pub(super) fn mix_color(from: [u8; 3], to: [u8; 3], amount: f64) -> String {
    let [r, g, b] = std::array::from_fn(|i| {
        let channel = (f64::from(from[i]) * (1.0 - amount) + f64::from(to[i]) * amount).round();
        u8::try_from(channel as i32).expect("an interpolation between two RGB channels")
    });
    format!("#{r:02x}{g:02x}{b:02x}")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum CellStyle {
    Normal,
    Bad,
    Good,
    Neutral,
    Calculation,
    CheckCell,
    ExplanatoryText,
    Input,
    LinkedCell,
    Note,
    Output,
    WarningText,
    Heading1,
    Heading2,
    Heading3,
    Heading4,
    Title,
    Total,
    Accent { accent: u8, tint: u8 },
    Comma,
    CommaZero,
    Currency,
    CurrencyZero,
    Percent,
}

/// Available named styles in gallery order.
pub fn cell_style_catalog() -> Vec<CellStyle> {
    use CellStyle as S;
    let mut styles = vec![
        S::Normal,
        S::Bad,
        S::Good,
        S::Neutral,
        S::Calculation,
        S::CheckCell,
        S::ExplanatoryText,
        S::Input,
        S::LinkedCell,
        S::Note,
        S::Output,
        S::WarningText,
        S::Heading1,
        S::Heading2,
        S::Heading3,
        S::Heading4,
        S::Title,
        S::Total,
    ];
    for tint in [20, 40, 60, 100] {
        styles.extend((1..=6).map(|accent| S::Accent { accent, tint }));
    }
    styles.extend([
        S::Comma,
        S::CommaZero,
        S::Currency,
        S::CurrencyZero,
        S::Percent,
    ]);
    styles
}

impl CellStyle {
    pub(super) fn patch(self) -> Result<FormatPatch, Error> {
        use CellStyle as S;
        let mut patch = FormatPatch::default();
        let pair =
            |fill: &str, text: &str| (Change::Set(fill.to_owned()), Change::Set(text.to_owned()));
        match self {
            S::Normal => {}
            S::Bad => (patch.fill_color, patch.text_color) = pair("#ffc7ce", "#9c0006"),
            S::Good => (patch.fill_color, patch.text_color) = pair("#c6efce", "#006100"),
            S::Neutral => (patch.fill_color, patch.text_color) = pair("#ffeb9c", "#9c6500"),
            S::Calculation => (patch.fill_color, patch.text_color) = pair("#f2f2f2", "#fa7d00"),
            S::CheckCell => (patch.fill_color, patch.text_color) = pair("#a5a5a5", "#ffffff"),
            S::Input => (patch.fill_color, patch.text_color) = pair("#ffcc99", "#3f3f76"),
            S::Note => (patch.fill_color, patch.text_color) = pair("#ffffcc", "#000000"),
            S::Output => (patch.fill_color, patch.text_color) = pair("#f2f2f2", "#3f3f3f"),
            S::WarningText => patch.text_color = Change::Set("#ff0000".into()),
            S::ExplanatoryText => {
                patch.text_color = Change::Set("#7f7f7f".into());
                patch.italic = Change::Set(true);
            }
            S::LinkedCell => {
                patch.text_color = Change::Set("#fa7d00".into());
                patch.underline = Change::Set(true);
            }
            S::Heading1 | S::Heading2 | S::Heading3 | S::Heading4 | S::Title | S::Total => {
                let size = match self {
                    S::Title => 18.0,
                    S::Heading1 => 15.0,
                    S::Heading2 => 13.0,
                    _ => 11.0,
                };
                patch.bold = Change::Set(true);
                patch.font_size = Change::Set(size);
                patch.text_color = Change::Set("#44546a".into());
            }
            S::Accent { accent, tint } => {
                if !(1..=6).contains(&accent) || ![20, 40, 60, 100].contains(&tint) {
                    return Err(Error::InvalidFormat(
                        "an accent needs a theme color and tint from the catalog",
                    ));
                }
                let base = rgb(THEME[usize::from(accent) + 3].1);
                let fill = mix_color([255; 3], base, f64::from(tint) / 100.0);
                (patch.fill_color, patch.text_color) =
                    pair(&fill, if tint == 100 { "#ffffff" } else { "#000000" });
            }
            S::Comma | S::CommaZero | S::Currency | S::CurrencyZero | S::Percent => {
                use NumberFormatKind as K;
                let format = match self {
                    S::Comma => home_number_format(HomeNumberFormat::Comma),
                    S::CommaZero => NumberFormat {
                        kind: K::Custom,
                        pattern: Some("#,##0".into()),
                    },
                    S::Currency => NumberFormat {
                        kind: K::Currency,
                        pattern: None,
                    },
                    S::CurrencyZero => NumberFormat {
                        kind: K::CurrencyRounded,
                        pattern: None,
                    },
                    _ => NumberFormat {
                        kind: K::Percent,
                        pattern: None,
                    },
                };
                patch.number_format = Change::Set(format);
            }
        }
        Ok(patch)
    }
}
