//! The workbook's file: every version ever written opens.

use std::fs;
use std::path::Path;

use usual_core::file::{self, VERSION};
use usual_core::{Error, Op, Value, Workbook};

/// Every fixture, by version. Each version the app has written has one: see `src/file.rs`.
fn fixtures() -> Vec<(u32, String)> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures");
    let mut fixtures: Vec<_> = fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter_map(|path| {
            let stem = path.file_stem()?.to_str()?;
            let version = stem.strip_prefix('v')?.parse().ok()?;
            Some((version, fs::read_to_string(&path).unwrap()))
        })
        .collect();
    fixtures.sort();
    fixtures
}

#[test]
fn every_version_has_a_fixture() {
    let versions: Vec<u32> = fixtures().into_iter().map(|(v, _)| v).collect();
    assert_eq!(versions, (1..=VERSION).collect::<Vec<_>>());
}

#[test]
fn every_fixture_opens() {
    for (version, json) in fixtures() {
        let workbook = file::from_json(&json).unwrap_or_else(|e| panic!("v{version}: {e}"));
        assert!(!workbook.sheets().is_empty(), "v{version}");
    }
}

#[test]
fn the_first_fixture_opens_as_it_was_written() {
    let (_, json) = &fixtures()[0];
    let workbook = file::from_json(json).unwrap();
    let names: Vec<_> = workbook.sheets().into_iter().map(|s| s.name).collect();
    assert_eq!(names, ["Budget", "Notes"]);
    let cost = workbook.cell("sheet-1", 1, 1).unwrap().unwrap();
    assert_eq!(cost.value, Value::Number(1200.0));
    let paid = workbook.cell("sheet-1", 2, 1).unwrap().unwrap();
    assert_eq!(paid.value, Value::Bool(true));
    assert_eq!(workbook.cells("b2c3").unwrap().len(), 1);
}

#[test]
fn a_workbook_comes_back_from_its_file_the_same() {
    let mut workbook = Workbook::new();
    let sheet = workbook.sheets()[0].id.clone();
    for (row, col, input) in [(0, 0, "a"), (5, 3, "-2e3"), (1_000_000, 16_000, "far")] {
        workbook
            .apply(Op::SetCell {
                sheet: sheet.clone(),
                row,
                col,
                input: input.into(),
            })
            .unwrap();
    }
    workbook
        .apply(Op::AddSheet {
            id: "two".into(),
            name: "Two".into(),
        })
        .unwrap();
    let json = file::to_json(&workbook);
    assert_eq!(file::from_json(&json).unwrap(), workbook);
    // Written twice, it is the same bytes.
    assert_eq!(file::to_json(&file::from_json(&json).unwrap()), json);
}

#[test]
fn a_newer_file_is_refused() {
    let json = format!(
        r#"{{"format":"usual-office/workbook","version":{},"sheets":[]}}"#,
        VERSION + 1
    );
    assert_eq!(
        file::from_json(&json),
        Err(Error::NewerFile {
            version: VERSION + 1
        })
    );
}

#[test]
fn what_is_not_a_workbook_is_refused() {
    let broken = [
        "",
        "[]",
        r#"{"format":"something/else","version":1,"sheets":[]}"#,
        r#"{"format":"usual-office/workbook","sheets":[]}"#,
        r#"{"format":"usual-office/workbook","version":0,"sheets":[]}"#,
        r#"{"format":"usual-office/workbook","version":1,"sheets":[]}"#,
        r#"{"format":"usual-office/workbook","version":1,"sheets":[{"id":"a","name":"A","cells":[{"row":0,"col":99999,"input":"x"}]}]}"#,
        r#"{"format":"usual-office/workbook","version":1,"sheets":[{"id":"a","name":"A","cells":[]},{"id":"a","name":"B","cells":[]}]}"#,
        r#"{"format":"usual-office/workbook","version":1,"sheets":[{"id":"a","name":"A","cells":[]}],"extra":1}"#,
    ];
    for json in broken {
        assert!(
            matches!(file::from_json(json), Err(Error::InvalidFile(_))),
            "{json}"
        );
    }
}

#[test]
fn the_v2_fixture_keeps_sheet_state_and_the_new_outer_edges_after_shrink() {
    let json = include_str!("fixtures/v2.json");
    let workbook = file::from_json(json).unwrap();
    let sheets = workbook.sheets();
    assert_eq!(sheets[0].name, "Budget");
    assert!(sheets[0].hidden);
    assert_eq!(sheets[0].color.as_deref(), Some("#11a65d"));
    assert_eq!(sheets[1].name, "Notes");
    assert!(!sheets[1].hidden);
    let id = &sheets[0].id;
    let layout = workbook.layout(id).unwrap();
    assert_eq!((layout.row_count, layout.column_count), (5, 4));
    assert_eq!((layout.frozen_rows, layout.frozen_columns), (2, 1));
    assert_eq!(layout.rows[0].height, Some(48));
    assert_eq!(layout.rows[0].hidden, Some(true));
    assert_eq!(layout.columns[0].width, Some(150));
    assert_eq!(layout.columns[0].hidden, Some(true));
    assert_eq!(workbook.cell(id, 0, 1).unwrap().unwrap().input, "1200");
    assert_eq!(workbook.formats(id).unwrap().len(), 6);
    assert_eq!(workbook.merges(id).unwrap().len(), 1);
    let edges = workbook.borders(id).unwrap();
    assert_eq!(edges.horizontal.len(), 20);
    assert_eq!(edges.vertical.len(), 20);
    let outer = edges.horizontal.last().unwrap();
    assert_eq!((outer.row, outer.col), (5, 3));
    let outer = edges.vertical.last().unwrap();
    assert_eq!((outer.row, outer.col), (4, 4));
    let written = file::to_json(&workbook);
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&written).unwrap(),
        serde_json::from_str::<serde_json::Value>(json).unwrap(),
    );
    assert_eq!(file::from_json(&written).unwrap(), workbook);
}

#[test]
fn v2_refuses_impossible_workbook_states() {
    let fixture: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/v2.json")).unwrap();
    for (path, bad) in [
        ("/sheets/1/hidden", serde_json::json!(true)),
        ("/sheets/0/layout/frozenColumns", serde_json::json!(5)),
        ("/sheets/0/cells/0/row", serde_json::json!(5)),
        (
            "/sheets/0/cells/0",
            serde_json::json!({"row": 1, "col": 3, "input": "covered"}),
        ),
        ("/sheets/0/horizontal/0/range/endRow", serde_json::json!(6)),
        ("/sheets/0/formats/0/value/fontSize", serde_json::json!(0)),
    ] {
        let mut file = fixture.clone();
        // `fontSize` is optional so its slot need not exist in the fixture.
        if let Some((parent, key)) = path.rsplit_once('/') {
            let parent = file.pointer_mut(parent).unwrap();
            if let Some(map) = parent.as_object_mut() {
                map.insert(key.into(), bad);
            } else {
                parent[key.parse::<usize>().unwrap()] = bad;
            }
        }
        assert!(
            matches!(
                file::from_json(&file.to_string()),
                Err(Error::InvalidFile(_))
            ),
            "{path}"
        );
    }
}
