//! Copying a file only where its bytes differ, so an unchanged one keeps its change time and VS
//! Code reads nothing anew.

use std::fs;
use std::path::Path;

use crate::support::error::{Error, Result};

/// Whether `target` already holds `bytes`; its size is compared before its contents are read.
fn holds(target: &Path, bytes: &[u8]) -> bool {
    let is_same_size = fs::metadata(target)
        .is_ok_and(|found| u64::try_from(bytes.len()).is_ok_and(|size| size == found.len()));
    is_same_size && fs::read(target).is_ok_and(|found| found == bytes)
}

/// Copies `source` to `target` where they differ; returns whether it did.
pub(super) fn copy_if_different(source: &Path, target: &Path) -> Result<bool> {
    let bytes = fs::read(source).map_err(Error::on("cannot read", source))?;
    write_if_different(target, &bytes)
}

/// Writes `bytes` to `target` where it holds others, creating its folder; returns whether it did.
pub(super) fn write_if_different(target: &Path, bytes: &[u8]) -> Result<bool> {
    if holds(target, bytes) {
        return Ok(false);
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(Error::on("cannot create", parent))?;
    }
    fs::write(target, bytes).map_err(Error::on("cannot write", target))?;
    Ok(true)
}
