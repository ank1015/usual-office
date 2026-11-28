//! Version 7 adds cell checkboxes, drawings, pivot tables, slicers and the new chart types.

use super::v3::{self, Charts};
use crate::{Error, Workbook};

pub(super) use v3::FileV3 as FileV7;

pub(super) fn read(json: serde_json::Value) -> Result<Workbook, Error> {
    v3::read_sheets(json, Charts::V4)
}
