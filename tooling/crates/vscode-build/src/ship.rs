//! Ships what the Node bundles of a build require at run time, and cannot hold, in a
//! `node_modules` beside them.

use std::collections::BTreeSet;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use rayon::prelude::{IntoParallelRefIterator, ParallelIterator};
use serde::{Deserialize, Serialize};
use vscode_sources::NODE_MODULES;

use crate::error::{Error, Result};

mod closure;
mod packages;
mod sync;
#[cfg(test)]
mod tests;

/// Marks a `node_modules` that a build wrote, which is the only kind it changes or removes.
const SHIPPED_MARKER: &str = ".vscode-svelte-shipped";
/// The extension of a native addon, which runs on one platform.
const ADDON_EXTENSION: &str = "node";

/// A dependency a bundle requires at run time.
#[derive(Debug, Deserialize)]
pub(crate) struct Dependency {
    /// The name it is required by.
    name: String,
    /// Its installed folder.
    folder: PathBuf,
}

/// The dependencies of the bundles in one folder.
#[derive(Debug, Deserialize)]
pub(crate) struct Bundled {
    /// The folder whose `node_modules` they go in.
    folder: PathBuf,
    direct: Vec<Dependency>,
}

/// What one build ships.
#[derive(Debug, Deserialize)]
pub(crate) struct Request {
    /// The extension folder.
    root: PathBuf,
    /// The packages the configuration names, imported by name or not.
    listed: Vec<String>,
    folders: Vec<Bundled>,
}

/// What one `node_modules` folder of the build output holds.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Shipped {
    /// The folder, absolute.
    folder: PathBuf,
    /// The packages the bundles require, without what those depend on.
    names: Vec<String>,
    /// Whether it holds files that run only on some platforms.
    is_platform_specific: bool,
}

/// Writes each folder's `node_modules`, and removes an earlier build's where nothing is left to
/// ship.
pub(crate) fn ship(request: &Request) -> Result<Vec<Shipped>> {
    // Each folder has a `node_modules` of its own, so they are written at once
    let shipped: Result<Vec<Option<Shipped>>> = request
        .folders
        .par_iter()
        .map(|bundled| {
            let unimported = unimported(request, &bundled.direct)?;
            let direct: Vec<&Dependency> = bundled.direct.iter().chain(&unimported).collect();
            ship_folder(&bundled.folder, &direct)
        })
        .collect();
    Ok(shipped?.into_iter().flatten().collect())
}

/// The configured packages no bundle imports by name, as one required by a computed name.
fn unimported(request: &Request, direct: &[Dependency]) -> Result<Vec<Dependency>> {
    request
        .listed
        .iter()
        .filter(|name| !direct.iter().any(|dependency| dependency.name == **name))
        .map(|name| {
            let folder = packages::find(name, &request.root)
                .ok_or_else(|| Error::NotInstalled(name.clone()))?;
            Ok(Dependency {
                name: name.clone(),
                folder,
            })
        })
        .collect()
}

fn ship_folder(folder: &Path, direct: &[&Dependency]) -> Result<Option<Shipped>> {
    let modules = folder.join(NODE_MODULES);
    let marker = modules.join(SHIPPED_MARKER);
    let is_foreign = modules.exists() && !marker.exists();
    if direct.is_empty() {
        if !is_foreign {
            remove_folder(&modules)?;
        }
        return Ok(None);
    }
    let names = direct.iter().map(|dependency| dependency.name.as_str());
    if is_foreign {
        return Err(Error::ForeignFolder {
            names: names.collect::<Vec<_>>().join(", "),
            folder: modules,
        });
    }

    let placements = closure::lay_out(direct, &modules)?;
    fs::create_dir_all(&modules).map_err(Error::file("cannot make", &modules))?;
    fs::write(&marker, "").map_err(Error::file("cannot write", &marker))?;
    let files = sync::packages(&modules, &placements, &marker)?;
    let is_platform_specific = placements.iter().any(|placed| placed.is_for_one_platform)
        || files.iter().any(|file| {
            file.extension()
                .is_some_and(|extension| extension == ADDON_EXTENSION)
        });
    Ok(Some(Shipped {
        names: names
            .collect::<BTreeSet<_>>()
            .into_iter()
            .map(str::to_owned)
            .collect(),
        folder: modules,
        is_platform_specific,
    }))
}

fn remove_folder(folder: &Path) -> Result<()> {
    match fs::remove_dir_all(folder) {
        Err(error) if error.kind() != ErrorKind::NotFound => {
            Err(Error::file("cannot remove", folder)(error))
        }
        _ => Ok(()),
    }
}
