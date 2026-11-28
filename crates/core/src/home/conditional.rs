use std::collections::{BTreeMap, HashMap};

use serde::{Deserialize, Serialize};

use crate::format::normalize_color;
use crate::formula::evaluate;
use crate::objects::{check_id, value_text};
use crate::{
    CellRef, Change, Condition, Error, FormatPatch, Range, Value, Workbook, translate_formula,
};

use super::styles::{mix_color, rgb};

/// One rule and all places it applies.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(deny_unknown_fields)]
pub struct ConditionalRule {
    pub id: String,
    pub ranges: Vec<Range>,
    /// The cell for which a custom formula is written, including after clearing part of a rule.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub anchor: Option<CellRef>,
    pub effect: ConditionalEffect,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum ConditionalEffect {
    Condition {
        condition: Condition,
        format: FormatPatch,
    },
    Duplicate {
        unique: bool,
        format: FormatPatch,
    },
    Rank {
        bottom: bool,
        percent: bool,
        count: u32,
        format: FormatPatch,
    },
    Average {
        below: bool,
        format: FormatPatch,
    },
    DataBar {
        color: String,
    },
    ColorScale {
        stops: Vec<ColorStop>,
    },
    Icons {
        set: IconSet,
        thresholds: Vec<f64>,
        reverse: bool,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(deny_unknown_fields)]
pub struct ColorStop {
    /// A position from 0 to 100 between the rule's minimum and maximum values.
    pub percent: f64,
    pub color: String,
}

/// The icon treatment and bin count. Each set orders its icons from lowest to highest.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub enum IconSet {
    ThreeArrows,
    ThreeArrowsGray,
    ThreeTriangles,
    ThreeTrafficLights,
    ThreeTrafficLightsRimmed,
    ThreeSigns,
    ThreeSymbolsCircled,
    ThreeSymbols,
    ThreeFlags,
    ThreeStars,
    FourArrows,
    FourArrowsGray,
    FourTrafficLights,
    FourRatings,
    FourRedToBlack,
    FiveArrows,
    FiveArrowsGray,
    FiveRatings,
    FiveQuarters,
    FiveBoxes,
}

impl IconSet {
    fn count(self) -> usize {
        match self {
            Self::FourArrows
            | Self::FourArrowsGray
            | Self::FourTrafficLights
            | Self::FourRatings
            | Self::FourRedToBlack => 4,
            Self::FiveArrows
            | Self::FiveArrowsGray
            | Self::FiveRatings
            | Self::FiveQuarters
            | Self::FiveBoxes => 5,
            _ => 3,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub struct ConditionalFormat {
    pub row: u32,
    pub col: u32,
    #[serde(default, skip_serializing_if = "FormatPatch::is_empty")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub format: FormatPatch,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub data_bar: Option<DataBar>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub icon: Option<RuleIcon>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
pub struct DataBar {
    pub color: String,
    /// Signed extent relative to the full cell width.
    pub fraction: f64,
    /// Where zero is measured from the left.
    pub axis: f64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
pub struct RuleIcon {
    pub set: IconSet,
    pub index: u32,
}

fn invalid() -> Error {
    Error::InvalidFormat("the conditional formatting rule's settings are invalid")
}

impl ConditionalEffect {
    fn normalize(&mut self) -> Result<(), Error> {
        match self {
            Self::Condition { condition, format } => {
                condition.check().map_err(|_| invalid())?;
                format.normalize()
            }
            Self::Rank {
                count,
                percent,
                format,
                ..
            } => {
                if *count == 0 || (*percent && *count > 100) {
                    return Err(invalid());
                }
                format.normalize()
            }
            Self::Duplicate { format, .. } | Self::Average { format, .. } => format.normalize(),
            Self::DataBar { color } => normalize_color(color),
            Self::ColorScale { stops } => {
                if !(2..=3).contains(&stops.len())
                    || stops
                        .first()
                        .is_none_or(|stop| stop.percent.abs() > f64::EPSILON)
                    || stops
                        .last()
                        .is_none_or(|stop| (stop.percent - 100.0).abs() > f64::EPSILON)
                    || stops.windows(2).any(|pair| {
                        pair[0].percent.partial_cmp(&pair[1].percent)
                            != Some(std::cmp::Ordering::Less)
                    })
                {
                    return Err(invalid());
                }
                for stop in stops {
                    normalize_color(&mut stop.color)?;
                }
                Ok(())
            }
            Self::Icons {
                set, thresholds, ..
            } => {
                if thresholds.len() + 1 != set.count()
                    || thresholds.iter().any(|n| !(0.0..=100.0).contains(n))
                    || thresholds.windows(2).any(|pair| pair[0] >= pair[1])
                {
                    return Err(invalid());
                }
                Ok(())
            }
        }
    }
}

pub(super) fn subtract_rules(rules: &mut Vec<ConditionalRule>, areas: &[Range]) {
    for area in areas {
        rules.retain_mut(|rule| {
            rule.ranges = rule
                .ranges
                .iter()
                .flat_map(|&range| match range.intersection(*area) {
                    Some(overlap) => range.around(overlap).collect(),
                    None => vec![range],
                })
                .collect();
            !rule.ranges.is_empty()
        });
    }
}

impl Workbook {
    pub(crate) fn rule_formulas_after_move(
        &self,
        from: usize,
        name: &str,
        change: crate::structure::Move,
    ) -> Result<Vec<(usize, String, String)>, Error> {
        let mut changed = Vec::new();
        for (index, sheet) in self.sheets.iter().enumerate() {
            for rule in &sheet.objects.conditional_rules {
                if let ConditionalEffect::Condition {
                    condition: Condition::CustomFormula { formula },
                    ..
                } = &rule.effect
                    && let Some(written) = crate::formula::moved_input(formula, change, |named| {
                        named.map_or(index == from, |named| named == name)
                    })
                {
                    let len = written.chars().count();
                    if len > crate::MAX_INPUT_LEN {
                        return Err(Error::InputTooLong { len });
                    }
                    changed.push((index, rule.id.clone(), written));
                }
            }
        }
        Ok(changed)
    }

    pub(super) fn set_conditional_rule(
        &mut self,
        id: &str,
        mut rule: ConditionalRule,
    ) -> Result<(), Error> {
        check_id(&rule.id)?;
        if rule.ranges.is_empty() {
            return Err(invalid());
        }
        for &range in &rule.ranges {
            range.check()?;
        }
        rule.effect.normalize()?;
        if let ConditionalEffect::Condition {
            condition: Condition::CustomFormula { .. },
            ..
        } = &rule.effect
        {
            let range = rule.ranges[0];
            let anchor = *rule.anchor.get_or_insert(CellRef {
                row: range.start_row,
                col: range.start_col,
            });
            CellRef::new(anchor.row, anchor.col)?;
        } else {
            rule.anchor = None;
        }
        let sheet = self.sheet_mut(id)?;
        let rules = &mut sheet.objects.conditional_rules;
        if let Some(existing) = rules.iter_mut().find(|existing| existing.id == rule.id) {
            *existing = rule;
        } else {
            rules.push(rule);
        }
        Ok(())
    }

    pub(super) fn edit_rule_order(
        &mut self,
        sheet: &str,
        id: &str,
        to: Option<usize>,
    ) -> Result<(), Error> {
        let rules = &mut self.sheet_mut(sheet)?.objects.conditional_rules;
        let from =
            rules
                .iter()
                .position(|rule| rule.id == id)
                .ok_or_else(|| Error::UnknownObject {
                    kind: "conditional rule",
                    id: id.to_owned(),
                })?;
        if to.is_some_and(|to| to >= rules.len()) {
            return Err(Error::Bounds(
                "the conditional rule's priority is past the last rule",
            ));
        }
        let rule = rules.remove(from);
        if let Some(to) = to {
            rules.insert(to, rule);
        }
        Ok(())
    }

    pub(super) fn clear_conditional_rules(
        &mut self,
        sheet: &str,
        areas: Option<&[Range]>,
    ) -> Result<(), Error> {
        let rules = &mut self.sheet_mut(sheet)?.objects.conditional_rules;
        if let Some(areas) = areas {
            for area in areas {
                area.check()?;
            }
            subtract_rules(rules, areas);
        } else {
            rules.clear();
        }
        Ok(())
    }

    /// The sheet's conditional rules, in priority order.
    ///
    /// # Errors
    ///
    /// When no sheet has the ID.
    pub fn conditional_rules(&self, sheet: &str) -> Result<Vec<ConditionalRule>, Error> {
        Ok(self.sheet(sheet)?.objects.conditional_rules.clone())
    }

    /// Effective conditional effects in the requested area, ordered by row then column.
    ///
    /// # Errors
    ///
    /// When the sheet or range is invalid, or a query covers over one million cells.
    pub fn conditional_formats(
        &self,
        id: &str,
        area: Range,
    ) -> Result<Vec<ConditionalFormat>, Error> {
        let index = self.sheet_index(id)?;
        area.check()?;
        let Some(area) = area.intersection(self.sheets[index].bounds()) else {
            return Ok(Vec::new());
        };
        if u64::from(area.end_row - area.start_row + 1)
            * u64::from(area.end_col - area.start_col + 1)
            > 1_000_000
        {
            return Err(Error::Bounds(
                "a conditional formatting query can cover up to one million cells",
            ));
        }
        let rules = &self.sheets[index].objects.conditional_rules;
        let mut result = BTreeMap::new();
        let mut cells = None;
        for rule in rules {
            let visible = rule
                .ranges
                .iter()
                .filter_map(|range| range.intersection(area))
                .collect::<Vec<_>>();
            if visible.is_empty() {
                continue;
            }
            let stats = if matches!(rule.effect, ConditionalEffect::Condition { .. }) {
                Stats::default()
            } else {
                let cells = match &cells {
                    Some(cells) => cells,
                    None => cells.insert(self.cells(id)?),
                };
                Stats::from_values(
                    cells.iter().filter_map(|cell| {
                        rule.ranges
                            .iter()
                            .any(|range| {
                                range.has(CellRef {
                                    row: cell.row,
                                    col: cell.col,
                                })
                            })
                            .then_some(&cell.value)
                    }),
                    &rule.effect,
                )
            };
            for inside in visible {
                for row in inside.start_row..=inside.end_row {
                    for col in inside.start_col..=inside.end_col {
                        let at = CellRef { row, col };
                        let value = self.calculated_value_at(index, at);
                        let effect = match &rule.effect {
                            ConditionalEffect::Condition { condition, format } => self
                                .rule_condition_holds(index, at, rule, condition, &value)
                                .then_some(Effect::Format(format)),
                            effect => stats.effect(effect, &value),
                        };
                        if let Some(effect) = effect {
                            apply_effect(
                                result.entry(at).or_insert_with(|| ConditionalFormat {
                                    row,
                                    col,
                                    format: FormatPatch::default(),
                                    data_bar: None,
                                    icon: None,
                                }),
                                effect,
                            );
                        }
                    }
                }
            }
        }
        Ok(result
            .into_values()
            .filter(|result| {
                !result.format.is_empty() || result.data_bar.is_some() || result.icon.is_some()
            })
            .collect())
    }
    fn rule_condition_holds(
        &self,
        sheet: usize,
        at: CellRef,
        rule: &ConditionalRule,
        condition: &Condition,
        value: &Value,
    ) -> bool {
        if let Condition::CustomFormula { formula } = condition {
            let Some(anchor) = rule.anchor else {
                return false;
            };
            let moved = translate_formula(
                formula,
                i64::from(at.row) - i64::from(anchor.row),
                i64::from(at.col) - i64::from(anchor.col),
            );
            match evaluate(&self.formulas, &self.sheets, sheet, at, &moved) {
                Value::Bool(b) => b,
                Value::Number(n) => n != 0.0,
                _ => false,
            }
        } else {
            condition.holds(value, &value_text(value), self.formulas.now().floor())
        }
    }
}

enum Effect<'a> {
    Format(&'a FormatPatch),
    Color(String),
    Bar(DataBar),
    Icon(RuleIcon),
}

fn apply_effect(result: &mut ConditionalFormat, effect: Effect<'_>) {
    match effect {
        Effect::Format(format) => result.format.fill_missing(format),
        Effect::Color(color) if result.format.fill_color.is_keep() => {
            result.format.fill_color = Change::Set(color);
        }
        Effect::Bar(bar) if result.data_bar.is_none() => result.data_bar = Some(bar),
        Effect::Icon(icon) if result.icon.is_none() => result.icon = Some(icon),
        _ => {}
    }
}

#[derive(Default)]
struct Stats {
    counts: HashMap<String, usize>,
    limits: Option<(f64, f64)>,
    cutoff: Option<f64>,
}

impl Stats {
    fn from_values<'a>(
        values: impl Iterator<Item = &'a Value>,
        effect: &ConditionalEffect,
    ) -> Self {
        let mut stats = Self::default();
        if matches!(effect, ConditionalEffect::Duplicate { .. }) {
            for key in values.filter_map(duplicate_key) {
                *stats.counts.entry(key).or_default() += 1;
            }
            return stats;
        }
        let mut numbers = values.filter_map(number).collect::<Vec<_>>();
        if numbers.is_empty() {
            return stats;
        }
        numbers.sort_unstable_by(f64::total_cmp);
        stats.limits = Some((numbers[0], numbers[numbers.len() - 1]));
        stats.cutoff = match effect {
            ConditionalEffect::Rank {
                bottom,
                percent,
                count,
                ..
            } => {
                let n = if *percent {
                    let count = *count as usize;
                    (numbers.len() / 100) * count + ((numbers.len() % 100) * count).div_ceil(100)
                } else {
                    *count as usize
                };
                let n = n.min(numbers.len());
                Some(numbers[if *bottom { n - 1 } else { numbers.len() - n }])
            }
            ConditionalEffect::Average { .. } => {
                let count = numbers.iter().map(|_| 1.0).sum::<f64>();
                Some(numbers.iter().map(|n| *n / count).sum())
            }
            _ => None,
        };
        stats
    }

    fn effect<'a>(&self, effect: &'a ConditionalEffect, value: &Value) -> Option<Effect<'a>> {
        if let ConditionalEffect::Duplicate { unique, format } = effect {
            let key = duplicate_key(value)?;
            let count = *self.counts.get(&key)?;
            return if *unique { count == 1 } else { count > 1 }.then_some(Effect::Format(format));
        }
        let n = number(value)?;
        let (min, max) = self.limits?;
        match effect {
            ConditionalEffect::Rank { bottom, format, .. } => {
                let cutoff = self.cutoff?;
                if *bottom { n <= cutoff } else { n >= cutoff }.then_some(Effect::Format(format))
            }
            ConditionalEffect::Average { below, format } => {
                let mean = self.cutoff?;
                if *below { n < mean } else { n > mean }.then_some(Effect::Format(format))
            }
            ConditionalEffect::DataBar { color } => {
                let left = min.min(0.0);
                let right = max.max(0.0);
                let axis = position(0.0, left, right);
                Some(Effect::Bar(DataBar {
                    color: color.clone(),
                    fraction: position(n, left, right) - axis,
                    axis,
                }))
            }
            ConditionalEffect::ColorScale { stops } => {
                let percent = position(n, min, max) * 100.0;
                let idx = stops
                    .partition_point(|stop| stop.percent <= percent)
                    .clamp(1, stops.len() - 1);
                let (a, b) = (&stops[idx - 1], &stops[idx]);
                let t = position(percent, a.percent, b.percent);
                Some(Effect::Color(mix_color(rgb(&a.color), rgb(&b.color), t)))
            }
            ConditionalEffect::Icons {
                set,
                thresholds,
                reverse,
            } => {
                let percent = position(n, min, max) * 100.0;
                let index = thresholds.partition_point(|point| *point <= percent);
                let index = if *reverse {
                    thresholds.len() - index
                } else {
                    index
                };
                Some(Effect::Icon(RuleIcon {
                    set: *set,
                    index: index as u32,
                }))
            }
            _ => None,
        }
    }
}

fn position(value: f64, min: f64, max: f64) -> f64 {
    if value <= min {
        0.0
    } else if value >= max {
        1.0
    } else {
        let span = max - min;
        if span.is_finite() {
            (value - min) / span
        } else {
            let scale = min.abs().max(max.abs());
            ((value / scale - min / scale) / (max / scale - min / scale)).clamp(0.0, 1.0)
        }
    }
}

fn number(value: &Value) -> Option<f64> {
    match value {
        Value::Number(value) if value.is_finite() => Some(*value),
        _ => None,
    }
}

fn duplicate_key(value: &Value) -> Option<String> {
    Some(match value {
        Value::Empty => return None,
        Value::Text(t) if t.is_empty() => return None,
        Value::Text(t) => format!("t{}", t.to_lowercase()),
        Value::Number(n) => format!("n{}", if *n == 0.0 { 0.0 } else { *n }),
        Value::Bool(b) => format!("b{b}"),
        Value::Error(code) => format!("e{code:?}"),
    })
}
