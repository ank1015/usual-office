//! Version 6 adds Home formatting, table style presets, notes, and the filter's last sort.

use super::v3::{self, Charts};
use crate::{Error, Workbook};

pub(super) use v3::FileV3 as FileV6;

pub(super) fn read(json: serde_json::Value) -> Result<Workbook, Error> {
    v3::read_sheets(json, Charts::V4)
}
