//! Copying a file only where its bytes differ, so an unchanged one keeps its change time and VS
//! Code reads nothing anew.

use std::fs;
use std::path::{Path, PathBuf};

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

/// What a module is written as before it takes its place, which nothing loads.
const PARTIAL_SUFFIX: &str = ".partial";

/// As [`copy_if_different`], but `target` is renamed into place, so who reads it meanwhile sees
/// the old content or the new, never a part of it.
pub(super) fn replace_if_different(source: &Path, target: &Path) -> Result<bool> {
    let bytes = fs::read(source).map_err(Error::on("cannot read", source))?;
    replace_bytes_if_different(&bytes, target)
}

/// As [`replace_if_different`], for bytes that are not in a file.
pub(super) fn replace_bytes_if_different(bytes: &[u8], target: &Path) -> Result<bool> {
    if holds(target, bytes) {
        return Ok(false);
    }
    let mut partial = target.as_os_str().to_owned();
    partial.push(PARTIAL_SUFFIX);
    let partial = PathBuf::from(partial);
    write_if_different(&partial, bytes)?;
    fs::rename(&partial, target).map_err(Error::on("cannot replace", target))?;
    Ok(true)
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
