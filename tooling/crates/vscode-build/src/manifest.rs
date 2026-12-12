//! What entrypoints declare of the manifest, written into `package.json` beside the hand-written
//! contributions. The manifest records what was written, so a declaration that is gone takes its
//! contribution with it.

use std::fs;
use std::path::Path;

use serde::Serialize;
use serde_json::{Map, Value};
use vscode_sources::MANIFEST_FILE;

use crate::error::{Error, Result};
use crate::manifest::merge::with_declarations;
use crate::manifest::model::Declarations;

mod identity;
mod merge;
pub(crate) mod model;
#[cfg(test)]
mod tests;
mod text;

/// What [`write`] did.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Written {
    is_changed: bool,
}

/// Writes `declared` into the manifest in `root`, only when that changes it. The file is swapped
/// in whole, and left for the next change when someone else wrote it meanwhile.
pub(crate) fn write(root: &Path, declared: &Declarations) -> Result<Written> {
    let unchanged = Written { is_changed: false };
    declared.ensure_unique_menus()?;
    let file = root.join(MANIFEST_FILE);
    let read = || fs::read_to_string(&file).map_err(Error::file("cannot read", &file));
    let text = read()?;
    let source: Map<String, Value> =
        serde_json::from_str(&text).map_err(|error| Error::invalid(&file, error.to_string()))?;
    let merged =
        with_declarations(source, declared).map_err(|reason| Error::invalid(&file, reason))?;
    let Some(manifest) = merged else {
        return Ok(unchanged);
    };
    let next = text::written_like(manifest, &text).map_err(Error::Encode)?;
    let is_written_already = next == text;
    if is_written_already {
        return Ok(unchanged);
    }

    let partial = root.join(format!("{MANIFEST_FILE}.{}", std::process::id()));
    fs::write(&partial, next).map_err(Error::file("cannot write", &partial))?;
    let is_untouched = read().is_ok_and(|current| current == text);
    let swapped = if is_untouched {
        fs::rename(&partial, &file).map_err(Error::file("cannot replace", &file))
    } else {
        Ok(())
    };
    let is_left_over = !is_untouched || swapped.is_err();
    if is_left_over {
        fs::remove_file(&partial).map_err(Error::file("cannot remove", &partial))?;
    }
    swapped.map(|()| Written {
        is_changed: is_untouched,
    })
}
