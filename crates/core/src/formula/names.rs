//! Workbook-scoped names. Expand expressions before dependency indexing so named
//! references use the same evaluator and invalidation as references written in a cell.

use std::collections::{BTreeMap, HashMap};

use serde::{Deserialize, Serialize};

use crate::objects::{check_id, check_table_name};
use crate::sheet::Sheet;
use crate::structure::Move;
use crate::{
    Condition, ConditionalEffect, Error, FormulaError, MAX_INPUT_LEN, Op, Value, Workbook,
};

use super::parse::{Kind, tokenize};
use super::structured::{Rename, rewrite_token};
use super::{Expr, Formula, Node, moved_input, name_char};

const MAX_NAME_DEPTH: usize = 64;
const MAX_EXPANDED_NODES: usize = 100_000;

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase")]
pub enum CalculationMode {
    #[default]
    Automatic,
    AutomaticExceptForDataTables,
    Manual,
}

/// A named expression, with a stable identity and a sheet for unqualified references.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DefinedName {
    pub id: String,
    pub name: String,
    pub sheet: String,
    pub refers_to: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub comment: Option<String>,
}

pub(super) type Names = BTreeMap<String, DefinedName>;

struct Expansion<'a> {
    sheets: &'a [Sheet],
    definitions: &'a Names,
    // None marks a definition already being expanded on this path.
    seen: HashMap<&'a str, Option<Node>>,
    nodes: Vec<Expr>,
    costs: Vec<usize>,
}

impl<'a> Expansion<'a> {
    fn nodes(&mut self, nodes: Vec<Expr>, root: Node, depth: usize) -> Node {
        if self.nodes.len() + nodes.len() > MAX_EXPANDED_NODES {
            return 0;
        }
        let mut remap = Vec::with_capacity(nodes.len());
        for node in nodes {
            if self.nodes.len() == MAX_EXPANDED_NODES {
                return 0;
            }
            let prior = |node: Node| remap[node];
            let mapped = match node {
                Expr::Unary(op, inner) => Expr::Unary(op, prior(inner)),
                Expr::Binary(op, a, b) => Expr::Binary(op, prior(a), prior(b)),
                Expr::Array(mut rows) => {
                    for node in rows.iter_mut().flatten() {
                        *node = prior(*node);
                    }
                    Expr::Array(rows)
                }
                Expr::Call(fun, mut args) => {
                    for node in &mut args {
                        *node = prior(*node);
                    }
                    Expr::Call(fun, args)
                }
                Expr::Table(table) if table.implicit => {
                    if let Some((key, definition)) =
                        self.definitions.get_key_value(&table.table.to_lowercase())
                    {
                        let node = self.definition(key, definition, depth);
                        remap.push(node);
                        continue;
                    }
                    Expr::Table(table)
                }
                node => node,
            };
            remap.push(self.nodes.len());
            self.costs.push(self.cost(&mapped));
            self.nodes.push(mapped);
        }
        remap[root]
    }

    fn cost(&self, node: &Expr) -> usize {
        let cap = MAX_EXPANDED_NODES + 1;
        let add = |total: usize, &child: &Node| (total + self.costs[child]).min(cap);
        match node {
            Expr::Unary(_, child) => add(1, child),
            Expr::Binary(_, left, right) => add(add(1, left), right),
            Expr::Array(items) => items.iter().flatten().fold(1, add),
            Expr::Call(_, args) => args.iter().fold(1, add),
            _ => 1,
        }
    }

    fn definition(&mut self, key: &'a str, definition: &DefinedName, depth: usize) -> Node {
        if let Some(node) = self.seen.get(key) {
            return node.unwrap_or(0);
        }
        if depth >= MAX_NAME_DEPTH {
            return 0;
        }
        let Some(sheet) = self
            .sheets
            .iter()
            .position(|sheet| sheet.id == definition.sheet)
        else {
            return 0;
        };
        self.seen.insert(key, None);
        let formula = Formula::parse(&definition.refers_to, sheet, |name| {
            find_sheet(self.sheets, name)
        });
        let node = self.nodes(formula.nodes, formula.root, depth + 1);
        self.seen.insert(key, Some(node));
        node
    }
}

fn find_sheet(sheets: &[Sheet], name: &str) -> Option<usize> {
    sheets
        .iter()
        .position(|sheet| sheet.name.to_lowercase() == name)
}

pub(super) fn compile(input: &str, sheet: usize, sheets: &[Sheet], definitions: &Names) -> Formula {
    let formula = Formula::parse(input, sheet, |name| find_sheet(sheets, name));
    if definitions.is_empty()
        || !formula
            .nodes
            .iter()
            .any(|node| matches!(node, Expr::Table(table) if table.implicit))
    {
        return formula;
    }
    let mut expansion = Expansion {
        sheets,
        definitions,
        seen: HashMap::new(),
        nodes: vec![Expr::Literal(Value::Error(FormulaError::Reference))],
        costs: vec![1],
    };
    let root = expansion.nodes(formula.nodes, formula.root, 0);
    // Indexed nodes can be shared by many references. Bound the actual evaluation
    // work as well, even when the same name appears twice in each nested definition.
    if expansion.costs[root] > MAX_EXPANDED_NODES {
        return Formula {
            nodes: vec![expansion.nodes.swap_remove(0)],
            root: 0,
            names: formula.names,
        };
    }
    Formula {
        nodes: expansion.nodes,
        root,
        names: formula.names,
    }
}

fn checked_length(input: &str) -> Result<(), Error> {
    let len = input.chars().count();
    if len > MAX_INPUT_LEN {
        return Err(Error::InputTooLong { len });
    }
    Ok(())
}

fn rename_bare(input: &str, old: &str, new: &str) -> Option<String> {
    let tokens = tokenize(input)?;
    let mut rewritten = String::new();
    let mut start = 0;
    for (index, token) in tokens.iter().enumerate() {
        let follows_qualifier = index
            .checked_sub(1)
            .is_some_and(|prior| tokens[prior].kind == Kind::Bang);
        let followed_by_syntax = tokens
            .get(index + 1)
            .is_some_and(|next| matches!(next.kind, Kind::Open | Kind::Bang | Kind::Colon));
        if token.kind == Kind::Word
            && !follows_qualifier
            && !followed_by_syntax
            && input[token.span.clone()].to_lowercase() == old
        {
            rewritten.push_str(&input[start..token.span.start]);
            rewritten.push_str(new);
            start = token.span.end;
        }
    }
    if start == 0 {
        return None;
    }
    rewritten.push_str(&input[start..]);
    Some(rewritten)
}

impl Workbook {
    /// All named expressions in the workbook, ordered by case-insensitive name.
    pub fn defined_names(&self) -> Vec<DefinedName> {
        self.formulas.names.values().cloned().collect()
    }

    /// When formula caches are automatically refreshed.
    pub fn calculation_mode(&self) -> CalculationMode {
        self.formulas.mode
    }

    pub(crate) fn apply_formula_options(&mut self, op: Op) -> Result<(), Error> {
        match op {
            Op::SetDefinedName { definition } => self.set_defined_name(definition),
            Op::RemoveDefinedName { id } => self.remove_defined_name(&id),
            Op::SetCalculationMode { mode } => {
                let calculate = self.formulas.mode == CalculationMode::Manual
                    && mode != CalculationMode::Manual;
                self.formulas.mode = mode;
                if calculate {
                    self.formulas.calculate(&self.sheets, None);
                }
                Ok(())
            }
            Op::CalculateWorkbook => {
                self.formulas.calculate(&self.sheets, None);
                Ok(())
            }
            Op::CalculateSheet { sheet } => {
                let index = self.sheet_index(&sheet)?;
                self.formulas.calculate(&self.sheets, Some(index));
                Ok(())
            }
            op => self.apply_data(op),
        }
    }

    fn set_defined_name(&mut self, mut definition: DefinedName) -> Result<(), Error> {
        check_id(&definition.id)?;
        let sheet = self.sheet_index(&definition.sheet)?;
        if let Err(Error::InvalidTableName { reason, .. }) = check_table_name(&definition.name) {
            return Err(Error::InvalidDefinedName(reason));
        }
        let key = definition.name.to_lowercase();
        if self
            .formulas
            .names
            .get(&key)
            .is_some_and(|other| other.id != definition.id)
            || self
                .sheets
                .iter()
                .flat_map(|sheet| &sheet.objects.tables)
                .any(|table| table.name.to_lowercase() == key)
        {
            return Err(Error::DuplicateDefinedName(definition.name));
        }
        if definition
            .comment
            .as_ref()
            .is_some_and(|text| text.chars().count() > 255)
        {
            return Err(Error::InvalidDefinedName(
                "a name's comment can have up to 255 characters",
            ));
        }
        checked_length(&definition.refers_to)?;
        if !definition.refers_to.starts_with('=')
            || Formula::try_parse(&definition.refers_to, sheet, |name| {
                find_sheet(&self.sheets, name)
            })
            .is_none()
        {
            return Err(Error::InvalidDefinedName(
                "a name must refer to a formula starting with =",
            ));
        }

        if let Some((old, original)) = self
            .formulas
            .names
            .iter()
            .find(|(_, old)| old.id == definition.id)
            && original.name != definition.name
        {
            let old = old.clone();
            if let Some(rewritten) = rename_bare(&definition.refers_to, &old, &definition.name) {
                checked_length(&rewritten)?;
                definition.refers_to = rewritten;
            }
            self.rename_defined_name(&old, &definition.name)?;
            self.formulas.names.remove(&old);
        }
        self.formulas.names.insert(key, definition);
        self.formulas.rebuild(&self.sheets);
        Ok(())
    }

    fn rename_defined_name(&mut self, old: &str, new: &str) -> Result<(), Error> {
        let rename = |input: &str| rename_bare(input, old, new);
        let validation = self.validations_after_reference_rewrite(rename)?;
        let changes = self
            .sheets
            .iter_mut()
            .flat_map(|data| {
                let inputs = data
                    .cells
                    .values_mut()
                    .filter(|input| input.starts_with('='));
                let conditional = data
                    .objects
                    .conditional_rules
                    .iter_mut()
                    .filter_map(|rule| {
                        if let ConditionalEffect::Condition {
                            condition: Condition::CustomFormula { formula },
                            ..
                        } = &mut rule.effect
                        {
                            Some(formula)
                        } else {
                            None
                        }
                    });
                let filter = data
                    .objects
                    .filter
                    .iter_mut()
                    .flat_map(|filter| &mut filter.criteria)
                    .filter_map(|column| {
                        if let Some(Condition::CustomFormula { formula }) =
                            &mut column.criteria.condition
                        {
                            Some(formula)
                        } else {
                            None
                        }
                    });
                inputs.chain(conditional).chain(filter)
            })
            .chain(
                self.formulas
                    .names
                    .iter_mut()
                    .filter(|(key, _)| key.as_str() != old)
                    .map(|(_, definition)| &mut definition.refers_to),
            );
        let mut edits = Vec::new();
        for input in changes {
            if let Some(next) = rename(input) {
                checked_length(&next)?;
                edits.push((input, next));
            }
        }
        for (input, next) in edits {
            *input = next;
        }
        self.restore_moved_validations(validation);
        Ok(())
    }

    pub(crate) fn follow_table_names(&mut self, change: &Rename) -> bool {
        let mut changed = false;
        for definition in self.formulas.names.values_mut() {
            let input = &mut definition.refers_to;
            let Some(tokens) = tokenize(input) else {
                continue;
            };
            let mut rewritten = String::new();
            let mut start = 0;
            for (index, token) in tokens.iter().enumerate() {
                let bare = token.kind == Kind::Word
                    && !tokens.get(index + 1).is_some_and(|next| {
                        matches!(next.kind, Kind::Open | Kind::Bang | Kind::Colon)
                    })
                    && !index
                        .checked_sub(1)
                        .is_some_and(|prior| tokens[prior].kind == Kind::Bang);
                if (bare || token.kind == Kind::Structured)
                    && let Some(text) = rewrite_token(&input[token.span.clone()], change, || None)
                {
                    rewritten.push_str(&input[start..token.span.start]);
                    rewritten.push_str(&text);
                    start = token.span.end;
                }
            }
            if start != 0 {
                rewritten.push_str(&input[start..]);
                if checked_length(&rewritten).is_ok() {
                    *input = rewritten;
                    changed = true;
                }
            }
        }
        changed
    }

    fn remove_defined_name(&mut self, id: &str) -> Result<(), Error> {
        let Some(key) = self
            .formulas
            .names
            .iter()
            .find(|(_, name)| name.id == id)
            .map(|(key, _)| key.clone())
        else {
            return Err(Error::UnknownObject {
                kind: "defined name",
                id: id.to_owned(),
            });
        };
        self.formulas.names.remove(&key);
        self.formulas.rebuild(&self.sheets);
        Ok(())
    }

    pub(crate) fn names_after_move(
        &self,
        id: &str,
        name: &str,
        change: Move,
    ) -> Result<Vec<Option<String>>, Error> {
        self.formulas
            .names
            .values()
            .map(|definition| {
                moved_input(&definition.refers_to, change, |qualified| {
                    qualified.map_or(definition.sheet == id, |s| s == name)
                })
                .map(|input| checked_length(&input).map(|()| input))
                .transpose()
            })
            .collect()
    }

    pub(crate) fn names_after_sheet_rename(
        &self,
        old: &str,
        new: &str,
    ) -> Result<Vec<Option<String>>, Error> {
        self.formulas
            .names
            .values()
            .map(|definition| {
                let change = renamed_qualifiers(&definition.refers_to, &self.sheets, old, new);
                if let Some(input) = &change {
                    checked_length(input)?;
                }
                Ok(change)
            })
            .collect()
    }

    pub(crate) fn update_name_references(&mut self, changes: Vec<Option<String>>) {
        for (definition, input) in self.formulas.names.values_mut().zip(changes) {
            if let Some(input) = input {
                definition.refers_to = input;
            }
        }
    }

    pub(crate) fn update_names_for_removed_sheet(&mut self, id: &str, name: &str) {
        let fallback = self
            .sheets
            .iter()
            .find(|sheet| !sheet.hidden)
            .expect("a workbook has a visible sheet");
        for definition in self.formulas.names.values_mut() {
            let local = definition.sheet == id;
            if local {
                definition.sheet.clone_from(&fallback.id);
            }
            if let Some(input) = super::rewrite::removed_sheet(&definition.refers_to, name, local) {
                definition.refers_to = input;
            }
        }
    }
}

pub(crate) fn renamed_qualifiers(
    input: &str,
    sheets: &[Sheet],
    old: &str,
    new: &str,
) -> Option<String> {
    let old = old.to_lowercase();
    let written = if new.chars().all(name_char) {
        new.to_owned()
    } else {
        format!("'{}'", new.replace('\'', "''"))
    };
    let formula = Formula::parse(input, 0, |name| find_sheet(sheets, name));
    let mut rewritten = String::new();
    let mut start = 0;
    for (span, name) in formula.names {
        if name == old {
            rewritten.push_str(&input[start..span.start]);
            rewritten.push_str(&written);
            start = span.end;
        }
    }
    if start == 0 {
        return None;
    }
    rewritten.push_str(&input[start..]);
    Some(rewritten)
}
