//! Version 9 adds worksheet validation rules and outlines.

use super::v3::{self, Charts};
use crate::{Error, Workbook};

pub(super) use v3::FileV3 as FileV9;

pub(super) fn read(json: serde_json::Value) -> Result<Workbook, Error> {
    v3::read_sheets(json, Charts::V4)
}
