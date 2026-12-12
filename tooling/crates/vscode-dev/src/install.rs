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
use crate::support::entries;
use crate::support::error::{Error, Result};
use crate::support::framework;
use crate::tasks::answer::{CompanionFiles, Loader};
use crate::tasks::bundle::bundle;
use crate::tasks::{self, Request};

mod argv;
mod companions;
mod files;
mod folder;
mod manifest;
mod registry;
mod runtime;
#[cfg(test)]
mod tests;
mod transpile;

pub(crate) use argv::{apply as enable_proposed_api, Consent};
use folder::find_installed;
pub(crate) use folder::{announce, place, running_folder, stage, withdraw, Shipped, IGNORE_FILE};
use manifest::contributed;
use registry::{listed, relist, rename};
pub(crate) use runtime::{
    compile_command as compile_runtime_command, is_source as is_runtime_source,
};
pub(crate) use transpile::Failures;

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
    pub(crate) extensions_directory: &'a Path,
    /// The entry and the options the task worked out.
    pub(crate) loader: &'a Loader,
    /// The folder beside the entry that holds the copied runtime.
    pub(crate) runtime_folder: &'a str,
    pub(crate) companion_files: &'a CompanionFiles,
    /// Whether the extension activates by its events, as the published one does.
    pub(crate) is_lazy_activation: bool,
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
    /// The new id the running window is handed over to, after a change of name or publisher.
    pub(crate) renamed: Option<String>,
    /// Whether the host modules resolve differently.
    pub(crate) is_resolution_changed: bool,
    /// What of the manifest cannot apply live, one line each.
    pub(crate) notices: Vec<String>,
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
    let is_unchanged = before == next;
    if is_unchanged {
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

/// The installed copy to bring up to date.
struct Located {
    folder: PathBuf,
    /// Every installed copy of this extension folder.
    copies: Vec<PathBuf>,
    /// The new id, when the copy was just made for it.
    renamed: Option<String>,
}

/// The copy installed as `identity`; for a new name, one made from an earlier copy.
fn locate(request: &Install<'_>, identity: &manifest::Identity, prefix: &str) -> Result<Located> {
    let own_root = request
        .loader
        .options
        .get("root")
        .map(|found| format!("\"root\":{found}"));
    let is_ours = |text: &str| {
        text.starts_with(prefix) && own_root.as_ref().is_some_and(|found| text.contains(found))
    };
    let files = request.companion_files;
    let copies = rename::copies(request.extensions_directory, files, is_ours);
    let (folder, renamed) = match find_installed(identity, request.extensions_directory) {
        Ok(folder) => (folder, None),
        Err(error) => {
            let Some(previous) = copies.first() else {
                return Err(error);
            };
            let folder = rename::succeed(previous, request.extensions_directory, identity, files)?;
            let id = format!("{}.{}", identity.publisher, identity.name);
            (folder, Some(id))
        }
    };
    Ok(Located {
        folder,
        copies,
        renamed,
    })
}

/// Hands over from the other copies and lists the extension as VS Code knows it: an uninstalled one is no longer
/// read from its folder, so it is listed again as it was.
fn reconcile_registry(
    request: &Install<'_>,
    copies: &[PathBuf],
    folder: &Path,
    identity: &manifest::Identity,
) -> Result<()> {
    let files = request.companion_files;
    rename::retire(copies, folder, identity, files)?;
    listed::ensure_listed(
        &request.extensions_directory.join(&files.list),
        folder,
        identity,
    )?;
    Ok(())
}

/// The folder of the running entry in the installed `folder`, beside which the loader's signal
/// and report files are. None when the manifest there names no entry.
pub(crate) fn entry_folder_of(folder: &Path) -> Option<PathBuf> {
    let entry = normalize(&folder.join(rename::main_of(folder)?));
    entry.parent().map(Path::to_path_buf)
}

/// Installs the loader; see the module's documentation. The runtime, the manifest and the
/// contributed files are brought up to date in parallel.
pub(crate) fn install(request: &Install<'_>) -> Result<Installed> {
    let root = normalize(request.root);
    let source = manifest::read(&root)?;
    let identity = manifest::identity(&source, &root)?;
    let prefix = entry_prefix(request.runtime_folder);
    let files = request.companion_files;
    let Located {
        folder,
        copies,
        renamed,
    } = locate(request, &identity, &prefix)?;
    // As installed, which the window knows it by
    let identity = manifest::Identity {
        version: identity.version,
        ..manifest::identity(&manifest::read(&folder)?, &folder)?
    };
    // A running loader stays where it is, whatever `main` the sources name now: the window reads
    // it, and the signals beside it
    let main = rename::main_of(&folder)
        .filter(|_| rename::entry_of(&folder).is_some_and(|text| text.starts_with(&prefix)))
        .unwrap_or_else(|| request.loader.main.as_str().to_owned());
    let entry = normalize(&folder.join(&main));
    let entry_folder = entry.parent().unwrap_or(&folder);
    let options = serde_json::to_string(&request.loader.options).map_err(Error::Encode)?;
    let next = format!("{prefix}{options});\n");
    // Not there yet, or not text, is no loader
    let before = fs::read_to_string(&entry).unwrap_or_default();
    let runtime_source = framework::folder().join(RUNTIME_SOURCE);
    let runtime_target = entry_folder.join(request.runtime_folder);
    // Until the loader said its companions are listed, only it can add them, so it still starts
    let is_seeded = folder.join(&files.folder).join(&files.seeded).is_file();
    let written = manifest::Written {
        root: &root,
        main: &main,
        is_lazy: request.is_lazy_activation && is_seeded,
        version_suffix: &files.refresh_suffix,
    };
    let (changed_modules, (synced, (is_any_file_changed, contributions))) = rayon::join(
        || runtime::copy(&runtime_source, &runtime_target),
        || {
            rayon::join(
                || manifest::sync(&folder, &source, written),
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
    let changes = synced?;
    let is_manifest_changed = changes.is_read_changed || is_any_file_changed?;
    reconcile_registry(request, &copies, &folder, &identity)?;
    if is_manifest_changed {
        expire_manifest_cache(
            &request
                .extensions_directory
                .join(&request.companion_files.list),
        )?;
    }
    let is_waiting = changes.is_activation_changed
        && !relist::is_active(&folder.join(&files.folder).join(&files.active));
    if is_waiting {
        let list = request.extensions_directory.join(&files.list);
        relist::relist(&list, &format!("{}.{}", identity.publisher, identity.name))?;
    }
    // An entry that was not this loader, such as a packaged build's, is not running it
    let is_already_loader = before.starts_with(&prefix);
    let changed_modules: Vec<String> = changed_modules
        .iter()
        .map(|name| name.to_string_lossy().replace('\\', "/"))
        .collect();
    let is_reconfigured = before != next;
    let loader = if !is_already_loader {
        LoaderChange::NotRunning
    } else if changed_modules.iter().any(|name| name != LOADER_FILE) {
        LoaderChange::Replaced
    } else if is_reconfigured {
        LoaderChange::Reconfigured
    } else {
        LoaderChange::Same
    };
    Ok(Installed {
        folder,
        entry,
        is_contributions_changed: contributions?,
        is_manifest_changed,
        renamed,
        is_resolution_changed: changes.is_resolution_changed,
        notices: changes.notices,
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
        extensions_directory: &options.extensions_directory,
        loader: &loader,
        runtime_folder: &answer.settings.runtime_folder,
        companion_files: &answer.settings.companion_files,
        is_lazy_activation: answer.settings.is_lazy_activation,
    })?;
    // What swaps the bundles is in place before the window loads them, so none waits for a reopen
    let entries = entries::discover(&answer.settings.entrypoints_folder);
    if !entries.is_empty() {
        let bundled = bundle(&options.root, &entries, options.is_web)?;
        let names = &answer.settings.companion_files;
        place(&options.root, &installed.folder, &bundled.outputs, names)?;
        place(&options.root, &installed.folder, &bundled.signals, names)?;
    }
    if let Some(notice) = enable_proposed_api(options, &installed)? {
        println!("{notice}");
    }
    println!(
        "{} now runs the extension from {}. Reload the window once. Run `vscode-svelte dev` while you edit.",
        installed.folder.display(),
        options.root.display()
    );
    Ok(())
}
