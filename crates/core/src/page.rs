//! A page: a tab of the workbook that is a web page of its own, its HTML (with its styles and
//! scripts) and the ranges of the workbook's sheets it reads, by name (decision 0021).
//!
//! A page has no cells (decision 0020): what it shows of the workbook, it reads from sheets.
//! Its bindings name a sheet by its ID and a range in it, and follow rows and columns inserted
//! and deleted there, as a component's do.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

use crate::sheet::Sheet;
use crate::transform::names::{self, Kept, Kind, On, Paste, Places};
use crate::{
    CellRef, ChartAnchor, ClipboardRange, ClipboardValidation, ComponentBinding, DataAxis,
    DataRange, DataValidation, Error, Op, PivotTable, Range, Restore, SheetKind, Slicer, Workbook,
};

/// The most a page's HTML holds, in UTF-8 bytes (1 MiB).
pub const MAX_PAGE_HTML_BYTES: usize = 1024 * 1024;
/// The most bindings one page has.
pub const MAX_PAGE_BINDINGS: usize = 256;

/// A page's content.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(feature = "tsify", derive(tsify::Tsify))]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Page {
    /// The whole page: a document (`<!doctype html>…`) or a fragment, with its `<style>` and
    /// `<script>`s. Run in a frame of its own, with no network.
    pub html: String,
    /// Named ranges of the workbook's sheets it reads (`data-bind="name"`, `usual.binding(…)`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "tsify", tsify(optional))]
    pub bindings: Vec<ComponentBinding>,
}

impl Page {
    fn check(&self, workbook: &Workbook) -> Result<(), Error> {
        if self.html.len() > MAX_PAGE_HTML_BYTES {
            return Err(Error::InvalidPage("a page's HTML must fit in 1 MiB"));
        }
        if self.bindings.len() > MAX_PAGE_BINDINGS {
            return Err(Error::InvalidPage("a page can have at most 256 bindings"));
        }
        let mut seen = BTreeSet::new();
        for binding in &self.bindings {
            if !crate::insert::component::is_valid_binding_name(&binding.name) {
                return Err(Error::InvalidPage(
                    "a binding's name is 1 to 64 letters, digits and _, not starting with a digit",
                ));
            }
            if !seen.insert(binding.name.as_str()) {
                return Err(Error::InvalidPage("two of a page's bindings have one name"));
            }
            let target = workbook.grid(&binding.source.sheet)?;
            binding.source.range.check()?;
            if !target.bounds().contains(binding.source.range) {
                return Err(Error::Bounds("a page binding's range is outside its sheet"));
            }
        }
        Ok(())
    }
}

impl Workbook {
    /// Adds a tab of a kind after the last: a sheet, or a page with nothing on it.
    pub(crate) fn add_tab(
        &mut self,
        id: String,
        name: String,
        kind: SheetKind,
    ) -> Result<(), Error> {
        self.add_sheet(id, name)?;
        let tab = self.sheets.last_mut().expect("just added");
        tab.kind = kind;
        if kind == SheetKind::Html {
            tab.page = Some(Page::default());
        }
        Ok(())
    }

    /// Makes a page's content this.
    pub(crate) fn set_page(&mut self, sheet: &str, page: Page) -> Result<(), Error> {
        let index = self.sheet_index(sheet)?;
        if self.sheets[index].kind != SheetKind::Html {
            return Err(Error::NotAPage(self.sheets[index].name.clone()));
        }
        page.check(self)?;
        self.sheets[index].page = Some(page);
        Ok(())
    }

    /// A page's content.
    ///
    /// # Errors
    ///
    /// [`Error::UnknownSheet`] when no tab has the ID, [`Error::NotAPage`] when it is not a page.
    pub fn page(&self, sheet: &str) -> Result<Page, Error> {
        let tab = &self.sheets[self.sheet_index(sheet)?];
        tab.page
            .clone()
            .ok_or_else(|| Error::NotAPage(tab.name.clone()))
    }

    /// A tab that is a grid of cells.
    pub(crate) fn grid(&self, id: &str) -> Result<&Sheet, Error> {
        let tab = self.sheet(id)?;
        if tab.kind == SheetKind::Sheet {
            Ok(tab)
        } else {
            Err(Error::NotAGrid(tab.name.clone()))
        }
    }

    /// Refuses an operation on the cells, rows, columns or objects of a tab that has none
    /// (decision 0020): one check, here, for every operation but those on tabs themselves.
    pub(crate) fn check_grids(&self, op: &Op) -> Result<(), Error> {
        match op {
            Op::AddSheet { .. }
            | Op::AddTab { .. }
            | Op::SetPage { .. }
            | Op::RenameSheet { .. }
            | Op::RemoveSheet { .. }
            | Op::SetSheetColor { .. }
            | Op::HideSheet { .. }
            | Op::ShowSheet { .. }
            | Op::MoveSheet { .. }
            | Op::DuplicateSheet { .. }
            | Op::Restore(_)
            | Op::ReplaceWorkbook { .. } => return Ok(()),
            _ => {}
        }
        if self.sheets.iter().all(|tab| tab.kind == SheetKind::Sheet) {
            return Ok(());
        }
        let mut named = Named::default();
        let _ = names::visit(&mut op.clone(), &mut named);
        for id in named.sheets {
            if self.sheet_index(&id).is_ok() {
                self.grid(&id)?;
            }
        }
        Ok(())
    }

    /// Every page binding to sheet `id`, edited: moved, or (`None`) gone.
    pub(crate) fn edit_page_bindings(&mut self, id: &str, edit: &impl Fn(Range) -> Option<Range>) {
        for tab in &mut self.sheets {
            let Some(page) = &mut tab.page else { continue };
            page.bindings.retain_mut(|binding| {
                if binding.source.sheet != id {
                    return true;
                }
                match edit(binding.source.range) {
                    Some(range) => {
                        binding.source.range = range;
                        true
                    }
                    None => false,
                }
            });
        }
    }
}

/// The sheets an operation names, found by [`names::visit`].
#[derive(Default)]
struct Named {
    sheets: Vec<String>,
}

impl Named {
    fn on(&mut self, on: On) {
        if let On::Sheet(sheet) = on {
            self.sheets.push(sheet.to_owned());
        }
    }
}

impl Places for Named {
    fn sheet(&mut self, sheet: &str) -> Kept {
        self.sheets.push(sheet.to_owned());
        Ok(())
    }
    fn home(&mut self, sheet: &mut String) {
        self.sheets.push(sheet.clone());
    }
    fn position(&mut self, _: &str, _: &mut u32) {}
    fn object(&mut self, _: Kind, sheet: Option<&str>, _: &str) -> Kept {
        self.sheets.extend(sheet.map(str::to_owned));
        Ok(())
    }
    fn cell(&mut self, on: On, _: &mut CellRef) -> Kept {
        self.on(on);
        Ok(())
    }
    fn cell_or(&mut self, on: On, _: &mut CellRef, _: Option<CellRef>) {
        self.on(on);
    }
    fn area(&mut self, on: On, _: &mut Range) -> Kept {
        self.on(on);
        Ok(())
    }
    fn areas(&mut self, on: On, _: &mut Vec<Range>) -> Kept {
        self.on(on);
        Ok(())
    }
    fn block(&mut self, on: On, _: &mut Range) -> Kept {
        self.on(on);
        Ok(())
    }
    fn table(&mut self, on: On, _: &mut Range) -> Kept {
        self.on(on);
        Ok(())
    }
    fn anchor(&mut self, on: On, _: &mut ChartAnchor) {
        self.on(on);
    }
    fn lines(&mut self, on: On, _: DataAxis, _: &mut u32, _: &mut u32) -> Kept {
        self.on(on);
        Ok(())
    }
    fn each_line(&mut self, on: On, _: DataAxis, _: &mut u32, _: &mut u32) -> Kept {
        self.on(on);
        Ok(())
    }
    fn line(&mut self, on: On, _: DataAxis, _: &mut u32) -> Kept {
        self.on(on);
        Ok(())
    }
    fn leading(&mut self, on: On, _: DataAxis, _: &mut u32) {
        self.on(on);
    }
    fn line_of(&mut self, on: On, _: Range, _: DataAxis, _: &mut u32) -> Kept {
        self.on(on);
        Ok(())
    }
    fn filter_column(&mut self, sheet: &str, _: &mut u32) -> Kept {
        self.sheet(sheet)
    }
    fn table_column(&mut self, _: &str, _: &mut u32) -> Kept {
        Ok(())
    }
    fn insertion(&mut self, on: On, _: DataAxis, _: bool, _: &mut Range) -> Kept {
        self.on(on);
        Ok(())
    }
    fn deletion(&mut self, on: On, _: DataAxis, _: bool, _: &mut Range) -> Kept {
        self.on(on);
        Ok(())
    }
    fn table_lines(&mut self, _: &str, _: DataAxis, _: &mut u32, _: &mut u32) -> Kept {
        Ok(())
    }
    fn data(&mut self, data: &mut DataRange) -> Kept {
        self.sheet(&data.sheet)
    }
    fn formula(&mut self, home: On, _: &mut String) {
        self.on(home);
    }
    fn definition(&mut self, home: On, _: &mut String) {
        self.on(home);
    }
    fn validation(&mut self, sheet: &str, _: &mut Range, _: &mut Option<DataValidation>) -> Kept {
        self.sheet(sheet)
    }
    fn snapshot(&mut self, sheet: &str, _: &mut CellRef, _: &mut ClipboardRange, _: Paste) -> Kept {
        self.sheet(sheet)
    }
    fn validations(
        &mut self,
        sheet: &str,
        _: &mut CellRef,
        _: &mut Range,
        _: &mut Vec<ClipboardValidation>,
    ) -> Kept {
        self.sheet(sheet)
    }
    fn pivot(&mut self, sheet: &str, _: &mut PivotTable) -> Kept {
        self.sheet(sheet)
    }
    fn slicer(&mut self, sheet: &str, _: &mut Slicer) -> Kept {
        self.sheet(sheet)
    }
    fn restore(&mut self, _: &mut Restore) -> Kept {
        Ok(())
    }
}
