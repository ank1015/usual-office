//! Version 12 follows Excel's printing: a sheet's print titles, header and footer and page
//! order. Gridlines and frozen rows are no longer printed by default: a sheet that does not
//! say otherwise prints neither (an earlier file's stored choice is kept as it was).

use super::v3::{self, Charts};
use crate::{Error, Workbook};

pub(super) use v3::FileV3 as FileV12;

pub(super) fn read(json: serde_json::Value) -> Result<Workbook, Error> {
    v3::read_sheets(json, Charts::V4)
}
