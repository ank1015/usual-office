//! Printing as Excel does: its defaults, print titles, headers and footers, and page order.

mod common;

use common::{FIRST, set};
use usual_core::{
    Error, HeaderFooter, HeaderFooterText, LineSpan, Op, PageOrder, PageSetup, PrintFields,
    PrintPage, PrintPlanRequest, PrintScope, Workbook, file,
};

fn plan(workbook: &Workbook, scope: PrintScope) -> Vec<PrintPage> {
    workbook
        .print_plan(&PrintPlanRequest {
            sheet: FIRST.into(),
            scope,
            selection: None,
            ignore_print_area: None,
            setup: None,
            fields: Some(PrintFields {
                file_name: "Budget".into(),
                date: "11/29/2026".into(),
                time: "9:30 AM".into(),
            }),
        })
        .unwrap()
}

fn sections(left: &str, center: &str, right: &str) -> HeaderFooterText {
    HeaderFooterText {
        left: left.into(),
        center: center.into(),
        right: right.into(),
    }
}

fn span(start: u32, end: u32) -> LineSpan {
    LineSpan { start, end }
}

#[test]
fn gridlines_and_frozen_rows_are_not_printed_unless_asked() {
    let setup = PageSetup::default();
    assert!(!setup.gridlines);
    assert!(!setup.repeat_frozen_rows);
    assert_eq!(setup.page_order, PageOrder::DownThenOver);

    let mut workbook = Workbook::new();
    set(&mut workbook, "A100", "last");
    workbook
        .apply(Op::Freeze {
            sheet: FIRST.into(),
            rows: 1,
            columns: 0,
        })
        .unwrap();
    // 45 rows of 20 pixels fit Letter's 912 between its normal margins.
    let pages = plan(&workbook, PrintScope::Sheet);
    assert_eq!(pages.len(), 3);
    assert_eq!(pages[1].rows[0], 45);
    assert!(!pages[0].setup.gridlines);

    workbook
        .apply(Op::SetPageSetup {
            sheet: FIRST.into(),
            setup: PageSetup {
                repeat_frozen_rows: true,
                ..setup
            },
        })
        .unwrap();
    let pages = plan(&workbook, PrintScope::Sheet);
    assert_eq!(pages[1].rows[..2], [0, 45]);
}

#[test]
fn print_titles_repeat_on_every_page_and_move_with_their_rows() {
    let mut workbook = Workbook::new();
    set(&mut workbook, "A100", "last");
    // 12 columns: two pages across.
    set(&mut workbook, "L1", "wide");
    for op in [
        Op::SetPrintTitles {
            sheet: FIRST.into(),
            rows: Some(span(0, 1)),
            columns: Some(span(0, 0)),
        },
        // The area starts after the titles: they are on its first page too.
        Op::SetPrintAreas {
            sheet: FIRST.into(),
            areas: vec![usual_core::Range {
                start_row: 4,
                start_col: 2,
                end_row: 99,
                end_col: 11,
            }],
        },
    ] {
        workbook.apply(op).unwrap();
    }
    let pages = plan(&workbook, PrintScope::Sheet);
    for page in &pages {
        assert_eq!(page.rows[..2], [0, 1]);
        assert_eq!(page.columns[0], 0);
    }
    // 43 rows after the two titles fill the first page.
    assert_eq!(pages[0].rows[2], 4);
    assert_eq!(pages[0].rows.len(), 45);
    assert_eq!(pages[1].rows[2], 47);

    workbook
        .apply(Op::InsertRows {
            sheet: FIRST.into(),
            at: 1,
            count: 2,
        })
        .unwrap();
    let layout = workbook.page_layout(FIRST).unwrap();
    assert_eq!(layout.print_titles.rows, Some(span(0, 3)));
    workbook
        .apply(Op::DeleteColumns {
            sheet: FIRST.into(),
            start: 0,
            end: 0,
        })
        .unwrap();
    assert_eq!(
        workbook.page_layout(FIRST).unwrap().print_titles.columns,
        None
    );
    assert_eq!(
        file::from_json(&file::to_json(&workbook)).unwrap(),
        workbook
    );

    let before = workbook.clone();
    for op in [
        Op::SetPrintTitles {
            sheet: FIRST.into(),
            rows: Some(span(3, 2)),
            columns: None,
        },
        Op::SetPrintTitles {
            sheet: FIRST.into(),
            rows: None,
            columns: Some(span(0, 20_000)),
        },
    ] {
        assert!(matches!(workbook.apply(op), Err(Error::Bounds(_))));
        assert_eq!(workbook, before);
    }
}

#[test]
fn headers_and_footers_work_out_excels_codes_with_a_different_first_page() {
    let mut workbook = Workbook::new();
    set(&mut workbook, "A100", "last");
    workbook
        .apply(Op::AddSheet {
            id: "two".into(),
            name: "Notes".into(),
        })
        .unwrap();
    set_two(&mut workbook);
    let texts = HeaderFooter {
        header: sections("&F", "&A", "&D &T"),
        footer: sections("", "Page &P of &N", "R&&D &X"),
        different_first: true,
        first_header: sections("", "Cover", ""),
        first_footer: HeaderFooterText::default(),
    };
    for sheet in [FIRST, "two"] {
        workbook
            .apply(Op::SetHeaderFooter {
                sheet: sheet.into(),
                header_footer: texts.clone(),
            })
            .unwrap();
    }
    let pages = plan(&workbook, PrintScope::Workbook);
    assert_eq!(pages.len(), 4);
    assert_eq!(pages[0].header, sections("", "Cover", ""));
    assert_eq!(pages[0].footer, HeaderFooterText::default());
    assert_eq!(
        pages[1].header,
        sections("Budget", "Sheet1", "11/29/2026 9:30 AM")
    );
    assert_eq!(pages[1].footer, sections("", "Page 2 of 4", "R&D &X"));
    // The next sheet's first page is its own first page.
    assert_eq!(pages[3].sheet, "two");
    assert_eq!(pages[3].header, sections("", "Cover", ""));
    // Normal margins put them 0.3 inches from the paper's edges.
    assert!((pages[0].header_margin - 28.8).abs() < 1e-9);
    assert!((pages[0].footer_margin - 28.8).abs() < 1e-9);
    assert_eq!(
        file::from_json(&file::to_json(&workbook)).unwrap(),
        workbook
    );

    let before = workbook.clone();
    let long = HeaderFooter {
        footer: sections(&"x".repeat(200), &"y".repeat(56), ""),
        ..texts
    };
    assert!(matches!(
        workbook.apply(Op::SetHeaderFooter {
            sheet: FIRST.into(),
            header_footer: long,
        }),
        Err(Error::Bounds(_))
    ));
    assert_eq!(workbook, before);
}

fn set_two(workbook: &mut Workbook) {
    common::set_on(workbook, "two", "A1", "note");
}

#[test]
fn pages_go_down_then_over_or_over_then_down() {
    let mut workbook = Workbook::new();
    // Two pages down, two across.
    set(&mut workbook, "L60", "corner");
    let firsts = |pages: &[PrintPage]| {
        pages
            .iter()
            .map(|page| (page.rows[0], page.columns[0]))
            .collect::<Vec<_>>()
    };
    assert_eq!(
        firsts(&plan(&workbook, PrintScope::Sheet)),
        [(0, 0), (45, 0), (0, 10), (45, 10)]
    );
    workbook
        .apply(Op::SetPageSetup {
            sheet: FIRST.into(),
            setup: PageSetup {
                page_order: PageOrder::OverThenDown,
                ..PageSetup::default()
            },
        })
        .unwrap();
    assert_eq!(
        firsts(&plan(&workbook, PrintScope::Sheet)),
        [(0, 0), (0, 10), (45, 0), (45, 10)]
    );
    assert_eq!(
        file::from_json(&file::to_json(&workbook)).unwrap(),
        workbook
    );
}
