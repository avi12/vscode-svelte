//! The installed copy of the loader runtime.

use std::collections::BTreeSet;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use rayon::prelude::*;

use crate::install::files::copy_if_different;
use crate::support::error::{Error, Result};
use crate::watching::contents::files_under;

/// A runtime module's extension: the tests and their helpers beside the modules stay behind.
const MODULE_EXTENSION: &str = "cjs";

/// The files under `folder`, relative to it.
fn relative_files(folder: &Path) -> impl Iterator<Item = PathBuf> + '_ {
    files_under(folder)
        .into_iter()
        .filter_map(move |file| file.strip_prefix(folder).ok().map(Path::to_path_buf))
}

/// Makes `target` hold the runtime's modules, writing only those whose bytes differ and removing
/// those it no longer has, each file in parallel.
///
/// Returns the modules written or removed, relative to `target`.
pub(super) fn copy(source: &Path, target: &Path) -> Result<Vec<PathBuf>> {
    let modules: BTreeSet<PathBuf> = relative_files(source)
        .filter(|name| {
            name.extension()
                .is_some_and(|found| found == MODULE_EXTENSION)
        })
        .collect();
    let stale: Vec<PathBuf> = relative_files(target)
        .filter(|name| !modules.contains(name))
        .collect();
    stale.par_iter().try_for_each(|name| {
        let file = target.join(name);
        match fs::remove_file(&file) {
            Err(error) if error.kind() != ErrorKind::NotFound => {
                Err(Error::on("cannot remove", &file)(error))
            }
            _ => Ok(()),
        }
    })?;
    let written = modules
        .par_iter()
        .map(|name| {
            let is_written = copy_if_different(&source.join(name), &target.join(name))?;
            Ok(is_written.then(|| name.clone()))
        })
        .collect::<Result<Vec<_>>>()?;
    Ok(stale
        .into_iter()
        .chain(written.into_iter().flatten())
        .collect())
}
