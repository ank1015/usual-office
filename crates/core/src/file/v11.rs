//! Version 11 adds a defined name's anchor, the cell its relative references are written
//! from, and names that start with a backslash.

use super::v3::{self, Charts};
use crate::{Error, Workbook};

pub(super) use v3::FileV3 as FileV11;

pub(super) fn read(json: serde_json::Value) -> Result<Workbook, Error> {
    v3::read_sheets(json, Charts::V4)
}
