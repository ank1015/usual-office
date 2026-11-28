//! A workbook, changed by operations.

use usual_core::{Error, Op, Value, Workbook};

fn set(sheet: &str, row: u32, col: u32, input: &str) -> Op {
    Op::SetCell {
        sheet: sheet.into(),
        row,
        col,
        input: input.into(),
    }
}

fn first_sheet(workbook: &Workbook) -> String {
    workbook.sheets()[0].id.clone()
}

#[test]
fn a_new_workbook_has_one_empty_sheet() {
    let workbook = Workbook::new();
    let sheets = workbook.sheets();
    assert_eq!(sheets.len(), 1);
    assert_eq!(sheets[0].name, "Sheet1");
    assert!(workbook.cells(&sheets[0].id).unwrap().is_empty());
}

#[test]
fn a_cell_keeps_its_input_and_says_its_value() {
    let mut workbook = Workbook::new();
    let sheet = first_sheet(&workbook);
    workbook.apply(set(&sheet, 2, 1, "12.5")).unwrap();
    workbook.apply(set(&sheet, 0, 0, "hello")).unwrap();

    let cell = workbook.cell(&sheet, 2, 1).unwrap().unwrap();
    assert_eq!(cell.input, "12.5");
    assert_eq!(cell.value, Value::Number(12.5));

    // Listed in row and then column order, whatever order they were set in.
    let cells = workbook.cells(&sheet).unwrap();
    let at: Vec<_> = cells.iter().map(|c| (c.row, c.col)).collect();
    assert_eq!(at, [(0, 0), (2, 1)]);
}

#[test]
fn an_empty_input_empties_the_cell() {
    let mut workbook = Workbook::new();
    let sheet = first_sheet(&workbook);
    workbook.apply(set(&sheet, 0, 0, "x")).unwrap();
    workbook.apply(set(&sheet, 0, 0, "  ")).unwrap();
    assert_eq!(workbook.cell(&sheet, 0, 0).unwrap(), None);
    assert!(workbook.cells(&sheet).unwrap().is_empty());
}

#[test]
fn a_refused_operation_changes_nothing() {
    let mut workbook = Workbook::new();
    let sheet = first_sheet(&workbook);
    workbook.apply(set(&sheet, 0, 0, "kept")).unwrap();
    let before = workbook.clone();

    let refused = [
        set("no-such-sheet", 0, 0, "x"),
        set(&sheet, usual_core::MAX_ROWS, 0, "x"),
        set(&sheet, 0, usual_core::MAX_COLS, "x"),
        set(&sheet, 0, 0, &"x".repeat(usual_core::MAX_INPUT_LEN + 1)),
        Op::RemoveSheet {
            sheet: sheet.clone(),
        },
        Op::AddSheet {
            id: sheet.clone(),
            name: "Other".into(),
        },
        Op::AddSheet {
            id: "s2".into(),
            name: "sheet1".into(),
        },
    ];
    for op in refused {
        assert!(workbook.apply(op.clone()).is_err(), "{op:?}");
        assert_eq!(workbook, before, "{op:?}");
    }
}

#[test]
fn sheets_are_added_renamed_and_removed() {
    let mut workbook = Workbook::new();
    let first = first_sheet(&workbook);
    workbook
        .apply(Op::AddSheet {
            id: "s2".into(),
            name: "Costs".into(),
        })
        .unwrap();
    workbook
        .apply(Op::RenameSheet {
            sheet: first.clone(),
            name: "Income".into(),
        })
        .unwrap();
    // A sheet may be renamed to its own name in another case.
    workbook
        .apply(Op::RenameSheet {
            sheet: "s2".into(),
            name: "COSTS".into(),
        })
        .unwrap();
    let names: Vec<_> = workbook.sheets().into_iter().map(|s| s.name).collect();
    assert_eq!(names, ["Income", "COSTS"]);

    workbook.apply(Op::RemoveSheet { sheet: first }).unwrap();
    assert_eq!(workbook.sheets().len(), 1);
    assert_eq!(
        workbook.apply(Op::RemoveSheet { sheet: "s2".into() }),
        Err(Error::LastSheet)
    );
}

#[test]
fn sheet_names_are_ones_excel_takes() {
    let mut workbook = Workbook::new();
    let sheet = first_sheet(&workbook);
    for name in [
        "",
        "  ",
        "a/b",
        "a[1]",
        "what?",
        "'quoted'",
        &"x".repeat(32),
    ] {
        let result = workbook.apply(Op::RenameSheet {
            sheet: sheet.clone(),
            name: name.into(),
        });
        assert!(
            matches!(result, Err(Error::InvalidSheetName { .. })),
            "{name:?}"
        );
    }
}

#[test]
fn every_error_has_a_code_and_a_message() {
    let errors = [
        Error::UnknownSheet("x".into()),
        Error::LastSheet,
        Error::NewerFile { version: 9 },
    ];
    for error in errors {
        assert!(!error.code().is_empty());
        assert!(!error.to_string().is_empty());
    }
}

#[test]
fn a_rename_that_would_make_an_input_too_long_is_refused_atomically() {
    let mut workbook = Workbook::new();
    let sheet = first_sheet(&workbook);
    workbook.apply(set(&sheet, 0, 0, "=Sheet1!A3")).unwrap();
    let formula = "=Sheet1!A3";
    let padding = " ".repeat(usual_core::MAX_INPUT_LEN - formula.len());
    workbook
        .apply(set(&sheet, 1, 0, &format!("{formula}{padding}")))
        .unwrap();
    let before = workbook.clone();
    assert!(matches!(
        workbook.apply(Op::RenameSheet {
            sheet,
            name: "A longer sheet name".into()
        }),
        Err(Error::InputTooLong { .. }),
    ));
    assert_eq!(workbook, before);
}
