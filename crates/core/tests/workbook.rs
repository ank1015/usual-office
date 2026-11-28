//! A workbook, changed by operations.

use usual_core::{
    Border, BorderPatch, BorderStyle, Change, Error, FormatPatch, MAX_COLS, MAX_ROWS, MergeHow, Op,
    Range, Value, Workbook, file,
};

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
        Op::ClearCells {
            sheet: "no-such-sheet".into(),
            ranges: vec![region(0, 0, 0, 0)],
        },
        Op::ClearCells {
            sheet: sheet.clone(),
            ranges: vec![region(0, 0, 0, 0), region(1, 1, 0, 1)],
        },
        Op::ClearCells {
            sheet: sheet.clone(),
            ranges: vec![region(0, 0, 0, 0), region(0, 0, MAX_ROWS, 0)],
        },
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
        Op::InsertRows {
            sheet: sheet.clone(),
            at: 0,
            count: 0,
        },
        Op::InsertColumns {
            sheet: sheet.clone(),
            at: 0,
            count: MAX_COLS,
        },
        Op::DeleteRows {
            sheet: sheet.clone(),
            start: 0,
            end: 1000,
        },
        Op::DeleteColumns {
            sheet: "no-such-sheet".into(),
            start: 0,
            end: 0,
        },
        Op::InsertCells {
            sheet: sheet.clone(),
            range: region(0, 26, 0, 26),
            shift: usual_core::InsertShift::Down,
        },
        Op::DeleteCells {
            sheet: sheet.clone(),
            range: region(1, 0, 0, 0),
            shift: usual_core::DeleteShift::Up,
        },
    ];
    for op in refused
        .into_iter()
        .chain(refused_home_operations(&sheet))
        .chain(refused_insert_operations(&sheet))
    {
        assert!(workbook.apply(op.clone()).is_err(), "{op:?}");
        assert_eq!(workbook, before, "{op:?}");
    }
}

fn refused_home_operations(sheet: &str) -> Vec<Op> {
    vec![
        Op::ClearSelection {
            sheet: sheet.to_owned(),
            ranges: vec![region(0, 0, 0, 0), region(1, 1, 0, 1)],
            mode: usual_core::ClearMode::All,
        },
        Op::SetNote {
            sheet: sheet.to_owned(),
            row: 0,
            col: 0,
            text: Some(" ".into()),
        },
        Op::SetFormat {
            sheet: sheet.to_owned(),
            range: region(0, 0, 0, 0),
            format: FormatPatch {
                indent: Change::Set(251),
                ..FormatPatch::default()
            },
        },
        Op::SetConditionalRule {
            sheet: sheet.to_owned(),
            rule: usual_core::ConditionalRule {
                id: "invalid".into(),
                ranges: vec![region(0, 0, 0, 0)],
                anchor: None,
                effect: usual_core::ConditionalEffect::DataBar {
                    color: "not a color".into(),
                },
            },
        },
        Op::AddStyledTable {
            sheet: sheet.to_owned(),
            id: "t1".into(),
            range: region(0, 0, 1, 1),
            name: "Sales".into(),
            has_header: false,
            style: usual_core::TableStyle {
                preset: Some(usual_core::TableStylePreset {
                    family: usual_core::TableStyleFamily::Dark,
                    index: 12,
                }),
                color: None,
            },
        },
        Op::ClearFilterCriteria {
            sheet: sheet.to_owned(),
        },
        Op::PasteSheet {
            id: "pasted".into(),
            snapshot: "not a workbook".into(),
        },
    ]
}

fn refused_insert_operations(sheet: &str) -> Vec<Op> {
    use usual_core::{
        CellRef, ChartAnchor, Drawing, DrawingContent, DrawingPlacement, ImageFormat,
        PivotAggregate, PivotMeasure, PivotSource, PivotTable, Slicer,
    };
    let cell = CellRef { row: 0, col: 0 };
    vec![
        Op::SetCheckboxes {
            sheet: sheet.to_owned(),
            ranges: vec![region(0, 0, 10_000, 10_000)],
            enabled: true,
        },
        Op::SetDrawing {
            sheet: sheet.to_owned(),
            drawing: Drawing {
                id: "image".into(),
                placement: DrawingPlacement::InCell { cell },
                content: DrawingContent::Picture {
                    format: ImageFormat::Png,
                    bytes: b"not a PNG".to_vec(),
                    alt_text: String::new(),
                },
            },
        },
        Op::SetPivotTable {
            sheet: sheet.to_owned(),
            pivot: PivotTable {
                id: "invalid".into(),
                source: PivotSource::Range {
                    sheet: sheet.to_owned(),
                    range: region(0, 0, 1, 1),
                },
                anchor: cell,
                rows: vec![],
                columns: vec![],
                filters: vec![],
                measures: vec![PivotMeasure {
                    field: 2,
                    aggregate: PivotAggregate::Sum,
                }],
            },
        },
        Op::SetSlicer {
            sheet: sheet.to_owned(),
            slicer: Slicer {
                id: "slicer".into(),
                pivots: vec!["no pivot".into()],
                field: 0,
                selected: vec![],
                anchor: ChartAnchor {
                    row: 0,
                    col: 0,
                    dx: 0,
                    dy: 0,
                },
                width: 100,
                height: 100,
            },
        },
    ]
}

#[test]
fn clearing_ranges_keeps_dimensions_and_formats_and_updates_other_sheets() {
    let mut workbook = Workbook::new();
    let sheet = first_sheet(&workbook);
    let layout = workbook.layout(&sheet).unwrap();
    workbook.apply(set(&sheet, 0, 0, "1")).unwrap();
    workbook.apply(set(&sheet, 1, 1, "2")).unwrap();
    workbook.apply(set(&sheet, 1, 0, "kept")).unwrap();
    workbook
        .apply(Op::SetFormat {
            sheet: sheet.clone(),
            range: region(1, 1, 1, 1),
            format: FormatPatch {
                bold: Change::Set(true),
                ..FormatPatch::default()
            },
        })
        .unwrap();
    let formats = workbook.formats(&sheet).unwrap();
    workbook
        .apply(Op::AddSheet {
            id: "other".into(),
            name: "Other".into(),
        })
        .unwrap();
    workbook
        .apply(set("other", 0, 0, "=Sheet1!A1+Sheet1!B2"))
        .unwrap();
    assert_eq!(
        workbook.cells("other").unwrap()[0].value,
        Value::Number(3.0)
    );
    workbook
        .apply(Op::ClearCells {
            sheet: sheet.clone(),
            ranges: vec![region(0, 0, 0, MAX_COLS - 1), region(0, 1, MAX_ROWS - 1, 1)],
        })
        .unwrap();
    let cells = workbook.cells(&sheet).unwrap();
    assert_eq!(cells.len(), 1);
    assert_eq!(cells[0].input, "kept");
    assert_eq!(workbook.layout(&sheet).unwrap(), layout);
    assert_eq!(workbook.formats(&sheet).unwrap(), formats);
    assert_eq!(
        workbook.cells("other").unwrap()[0].value,
        Value::Number(0.0)
    );
}

fn region(start_row: u32, start_col: u32, end_row: u32, end_col: u32) -> Range {
    Range {
        start_row,
        start_col,
        end_row,
        end_col,
    }
}

fn cell_style_and_merge_refusals(sheet: &str) -> [(Op, &'static str); 6] {
    let backwards = region(5, 5, 4, 4);
    let far = region(MAX_ROWS - 1, MAX_COLS - 1, MAX_ROWS - 1, MAX_COLS - 1);
    [
        (
            Op::SetFormat {
                sheet: sheet.into(),
                range: far,
                format: FormatPatch {
                    font_size: Change::Set(0.0),
                    ..FormatPatch::default()
                },
            },
            "invalid_format",
        ),
        (
            Op::ClearFormat {
                sheet: sheet.into(),
                range: backwards,
            },
            "out_of_bounds",
        ),
        (
            Op::SetBorders {
                sheet: sheet.into(),
                range: far,
                borders: BorderPatch {
                    top: Change::Set(Border {
                        style: BorderStyle::Solid,
                        color: "#gg0000".into(),
                    }),
                    ..BorderPatch::default()
                },
            },
            "invalid_format",
        ),
        (
            Op::Merge {
                sheet: sheet.into(),
                range: region(0, 1, 0, 2),
                how: MergeHow::All,
            },
            "invalid_merge",
        ),
        (
            Op::Unmerge {
                sheet: sheet.into(),
                range: backwards,
            },
            "out_of_bounds",
        ),
        (set(sheet, 0, 1, ""), "invalid_merge"),
    ]
}

fn layout_refusals(sheet: &str) -> [(Op, &'static str); 8] {
    [
        (
            Op::SetColumnWidth {
                sheet: sheet.into(),
                start: 0,
                end: 1,
                width: 1,
            },
            "out_of_bounds",
        ),
        (
            Op::SetRowHeight {
                sheet: sheet.into(),
                start: 0,
                end: 1,
                height: 2001,
            },
            "out_of_bounds",
        ),
        (
            Op::HideRows {
                sheet: sheet.into(),
                start: 0,
                end: MAX_ROWS,
            },
            "out_of_bounds",
        ),
        (
            Op::HideColumns {
                sheet: sheet.into(),
                start: 1,
                end: 0,
            },
            "out_of_bounds",
        ),
        (
            Op::ShowRows {
                sheet: sheet.into(),
                start: 1,
                end: 0,
            },
            "out_of_bounds",
        ),
        (
            Op::ShowColumns {
                sheet: sheet.into(),
                start: 0,
                end: MAX_COLS,
            },
            "out_of_bounds",
        ),
        (
            Op::Freeze {
                sheet: sheet.into(),
                rows: 2,
                columns: 27,
            },
            "out_of_bounds",
        ),
        (
            Op::SetSheetSize {
                sheet: sheet.into(),
                rows: 1,
                columns: 0,
            },
            "out_of_bounds",
        ),
    ]
}

fn sheet_refusals(sheet: &str) -> [(Op, &'static str); 6] {
    [
        (
            Op::SetSheetColor {
                sheet: sheet.into(),
                color: Some("red".into()),
            },
            "invalid_format",
        ),
        (
            Op::ShowSheet {
                sheet: "missing".into(),
            },
            "unknown_sheet",
        ),
        (
            Op::HideSheet {
                sheet: sheet.into(),
            },
            "last_visible_sheet",
        ),
        (
            Op::MoveSheet {
                sheet: sheet.into(),
                to: 1,
            },
            "out_of_bounds",
        ),
        (
            Op::DuplicateSheet {
                sheet: sheet.into(),
                id: sheet.into(),
            },
            "duplicate_sheet_id",
        ),
        (
            Op::DuplicateSheet {
                sheet: sheet.into(),
                id: String::new(),
            },
            "invalid_sheet_id",
        ),
    ]
}

#[test]
fn refused_sheet_model_operations_leave_the_whole_workbook_unchanged() {
    let mut workbook = Workbook::new();
    let sheet = first_sheet(&workbook);
    workbook.apply(set(&sheet, 0, 0, "kept")).unwrap();
    workbook
        .apply(Op::Merge {
            sheet: sheet.clone(),
            range: region(0, 0, 0, 1),
            how: MergeHow::All,
        })
        .unwrap();
    let before = workbook.clone();
    for (op, code) in cell_style_and_merge_refusals(&sheet)
        .into_iter()
        .chain(layout_refusals(&sheet))
        .chain(sheet_refusals(&sheet))
    {
        assert_eq!(
            workbook.apply(op.clone()).unwrap_err().code(),
            code,
            "{op:?}"
        );
        assert_eq!(workbook, before, "{op:?}");
    }
}

#[test]
fn full_sheet_edits_keep_formats_and_borders_compact_until_listed() {
    let mut workbook = Workbook::new();
    let sheet = first_sheet(&workbook);
    let full = region(0, 0, MAX_ROWS - 1, MAX_COLS - 1);
    let border = Border {
        style: BorderStyle::Double,
        color: "#01ab23".into(),
    };
    workbook
        .apply(Op::SetFormat {
            sheet: sheet.clone(),
            range: full,
            format: FormatPatch {
                bold: Change::Set(true),
                ..FormatPatch::default()
            },
        })
        .unwrap();
    workbook
        .apply(Op::SetBorders {
            sheet: sheet.clone(),
            range: full,
            borders: BorderPatch {
                inner_horizontal: Change::Set(border.clone()),
                ..BorderPatch::default()
            },
        })
        .unwrap();
    assert_eq!(
        workbook
            .format(&sheet, MAX_ROWS - 1, MAX_COLS - 1)
            .unwrap()
            .bold,
        Some(true)
    );

    let json = file::to_json(&workbook);
    assert!(json.len() < 1000);
    let mut opened = file::from_json(&json).unwrap();
    assert_eq!(opened, workbook);
    opened
        .apply(Op::SetSheetSize {
            sheet: sheet.clone(),
            rows: 1,
            columns: 1,
        })
        .unwrap();
    assert_eq!(opened.formats(&sheet).unwrap().len(), 1);
    let edges = opened.borders(&sheet).unwrap().horizontal;
    assert_eq!(edges.len(), 1);
    assert_eq!(
        (edges[0].row, edges[0].col, &edges[0].border),
        (1, 0, &border)
    );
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
        Err(Error::LastVisibleSheet)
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
        Error::LastVisibleSheet,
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
