//! Points the installed copy of an extension at its sources: its entry (the manifest's `main`)
//! becomes the loader, which runs the host modules from the extension folder and swaps each one on
//! edit; the loader's runtime is copied beside it; the installed manifest follows the extension
//! folder's without its contributions, which companions beside it hold, so the loader swaps them
//! live. Safe to repeat: a file is written only where its bytes differ.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use vscode_sources::normalize;

use crate::command::Options;
use crate::support::error::{Error, Result};
use crate::support::framework;
use crate::tasks::answer::{CompanionFiles, Loader};
use crate::tasks::{self, Request};

mod companions;
mod contributed;
mod files;
mod folder;
mod manifest;
mod runtime;
#[cfg(test)]
mod tests;

pub(crate) use folder::{announce, place, running_folder, stage, Shipped};
use folder::{find_by_loader, find_installed};

/// The runtime module the installed entry requires.
const LOADER_FILE: &str = "loader.cjs";
/// The loader module's export that takes the loader's options and returns the extension's exports.
const LOADER_EXPORT: &str = "createLoader";
/// The loader runtime this package ships, from its folder.
const RUNTIME_SOURCE: &str = "src/runtime";

/// What [`install`] works on.
pub(crate) struct Install<'a> {
    /// The extension folder, absolute.
    pub(crate) root: &'a Path,
    /// The folder of the installed extensions, absolute.
    pub(crate) extensions_dir: &'a Path,
    /// The entry and the options the task worked out.
    pub(crate) loader: &'a Loader,
    /// The folder beside the entry that holds the copied runtime.
    pub(crate) runtime_folder: &'a str,
    pub(crate) companion_files: &'a CompanionFiles,
}

/// What [`install`] changed.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Installed {
    /// The installed copy of the extension.
    pub(crate) folder: PathBuf,
    /// The loader's entry file in it.
    pub(crate) entry: PathBuf,
    /// Whether the contributions differ, which the running loader swaps in.
    pub(crate) is_contributions_changed: bool,
    /// Whether the manifest or a file of its own differs, which a window reload reads.
    pub(crate) is_manifest_changed: bool,
    /// Whether the sources name another extension than the installed one, which takes a reinstall.
    pub(crate) is_rename_pending: bool,
    /// What of the loader differs.
    pub(crate) loader: LoaderChange,
    /// The changed runtime modules, from the runtime's folder with `/`.
    pub(crate) changed_modules: Vec<String>,
}

impl Installed {
    /// Whether the running loader's own module differs, which only a window reload runs.
    pub(crate) fn is_bootstrap_changed(&self) -> bool {
        self.loader != LoaderChange::NotRunning
            && self.changed_modules.iter().any(|name| name == LOADER_FILE)
    }
}

/// How the running extension takes the installed loader.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum LoaderChange {
    /// The installed entry was not this loader, so only a window reload runs it.
    NotRunning,
    /// It is as it was.
    Same,
    /// Only its options differ, which the running loader takes with a new module runner.
    Reconfigured,
    /// Runtime modules differ, which the running loader takes by loading them anew.
    Replaced,
}

/// What the installed entry begins with, before the loader's options.
fn entry_prefix(runtime_folder: &str) -> String {
    format!("module.exports = require(\"./{runtime_folder}/{LOADER_FILE}\").{LOADER_EXPORT}(")
}

/// Writes the entry where it differs from `before`.
fn write_entry(entry: &Path, before: &str, next: &str) -> Result<()> {
    if before == next {
        return Ok(());
    }
    if let Some(parent) = entry.parent() {
        fs::create_dir_all(parent).map_err(Error::on("cannot create", parent))?;
    }
    fs::write(entry, next).map_err(Error::on("cannot write", entry))
}

/// Makes the next window reload read the changed manifest: VS Code otherwise starts from its
/// cached copy, and only a second reload would watch the themes.
fn expire_manifest_cache(list: &Path) -> Result<()> {
    if !list.is_file() {
        return Ok(());
    }
    let file = fs::File::options()
        .write(true)
        .open(list)
        .map_err(Error::on("cannot open", list))?;
    file.set_modified(SystemTime::now())
        .map_err(Error::on("cannot touch", list))
}

/// Installs the loader; see the module's documentation. The runtime, the manifest and the
/// contributed files are brought up to date in parallel.
pub(crate) fn install(request: &Install<'_>) -> Result<Installed> {
    let root = normalize(request.root);
    let source = manifest::read(&root)?;
    let identity = manifest::identity(&source, &root)?;
    let prefix = entry_prefix(request.runtime_folder);
    let folder = find_installed(&identity, request.extensions_dir).or_else(|error| {
        let main = request.loader.main.as_str();
        let own_root = format!(
            "\"root\":{}",
            request.loader.options.get("root").ok_or(error)?
        );
        find_by_loader(request.extensions_dir, main, |text| {
            text.starts_with(&prefix) && text.contains(&own_root)
        })
        .ok_or_else(|| Error::NotInstalled {
            id: format!("{}.{}", identity.publisher, identity.name),
            folder: request.extensions_dir.to_path_buf(),
        })
    })?;
    // The window knows the extension by the id it was installed under, which a rename keeps
    let installed_identity = manifest::identity(&manifest::read(&folder)?, &folder)?;
    let is_rename_pending = !installed_identity.names_same_extension(&identity);
    let identity = manifest::Identity {
        version: identity.version,
        ..installed_identity
    };
    let entry = normalize(&folder.join(&request.loader.main));
    let entry_folder = entry.parent().unwrap_or(&folder);
    let options = serde_json::to_string(&request.loader.options).map_err(Error::Encode)?;
    let next = format!("{prefix}{options});\n");
    // Not there yet, or not text, is no loader
    let before = fs::read_to_string(&entry).unwrap_or_default();
    let runtime_source = framework::folder().join(RUNTIME_SOURCE);
    let runtime_target = entry_folder.join(request.runtime_folder);
    let (changed_modules, (is_manifest_synced, (is_any_file_changed, contributions))) = rayon::join(
        || runtime::copy(&runtime_source, &runtime_target),
        || {
            rayon::join(
                || manifest::sync(&folder, &source, request.loader.main.as_str()),
                || {
                    rayon::join(
                        || contributed::sync(&folder, &root, &source),
                        || {
                            companions::sync(
                                &folder,
                                &root,
                                &identity,
                                &source,
                                request.companion_files,
                            )
                        },
                    )
                },
            )
        },
    );
    let changed_modules = changed_modules?;
    // Only now, so the entry never requires a runtime that is not there
    write_entry(&entry, &before, &next)?;
    let is_manifest_changed = is_manifest_synced? || is_any_file_changed?;
    if is_manifest_changed {
        expire_manifest_cache(&request.extensions_dir.join(&request.companion_files.list))?;
    }
    // An entry that was not this loader, such as a packaged build's, is not running it
    let is_already_loader = before.starts_with(&prefix);
    let changed_modules: Vec<String> = changed_modules
        .iter()
        .map(|name| name.to_string_lossy().replace('\\', "/"))
        .collect();
    let loader = if !is_already_loader {
        LoaderChange::NotRunning
    } else if changed_modules.iter().any(|name| name != LOADER_FILE) {
        LoaderChange::Replaced
    } else if before != next {
        LoaderChange::Reconfigured
    } else {
        LoaderChange::Same
    };
    Ok(Installed {
        folder,
        entry,
        is_contributions_changed: contributions?,
        is_manifest_changed,
        is_rename_pending,
        loader,
        changed_modules,
    })
}

/// `vscode-dev install`: asks the task for the loader, installs it once, and says what to do next.
pub(crate) fn install_once(options: &Options) -> Result<()> {
    let answer = tasks::run(&Request {
        root: &options.root,
        config: None,
        is_declarations_wanted: true,
        is_pages_wanted: false,
        is_loader_wanted: true,
    })?;
    let loader = answer
        .loader
        .ok_or(Error::Failed("working out the loader"))?;
    let installed = install(&Install {
        root: &options.root,
        extensions_dir: &options.extensions_dir,
        loader: &loader,
        runtime_folder: &answer.settings.runtime_folder,
        companion_files: &answer.settings.companion_files,
    })?;
    println!(
        "{} now runs the extension from {}. Reload the window once. Run `vscode-svelte dev` while you edit.",
        installed.folder.display(),
        options.root.display()
    );
    Ok(())
}
