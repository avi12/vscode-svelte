//! Bringing the installed copy up to date, and saying what waits for a reload the user chooses.
//! Nothing here reloads a window or restarts the extension host: the running loader takes new
//! options and a new module runner live, by the signal.

use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;

use crate::check::manifest;
use crate::command::Options;
use crate::install::{install, Install, Installed, LoaderChange};
use crate::support::error::{Error, Result};
use crate::tasks::answer::{Answer, Loader, Settings};

/// What a batch asks of the installed copy.
#[derive(Debug, Clone, Copy)]
pub(in crate::session) struct Sync {
    /// Whether the host modules must start anew whatever changed.
    pub(in crate::session) is_restart_needed: bool,
}

/// What a signal says of a change of the runtime, besides the options.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Change<'a> {
    modules: &'a [String],
    is_restart_needed: bool,
}

/// Hands the running loader its options, and what changed of its runtime.
fn signal(
    installed: &Installed,
    loader: &Loader,
    settings: &Settings,
    name: &str,
    change: Option<&Change<'_>>,
) -> Result<()> {
    let Some(folder) = installed.entry.parent() else {
        return Ok(());
    };
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_millis());
    let options = serde_json::to_string(&loader.options).map_err(Error::Encode)?;
    let file = folder.join(&settings.signal_file);
    let mut text = format!("{name} {millis}\n{options}");
    if let Some(found) = change {
        text.push('\n');
        text.push_str(&serde_json::to_string(found).map_err(Error::Encode)?);
    }
    fs::write(&file, text).map_err(Error::on("cannot write", &file))
}

/// Says what a change of the installed or staged manifest comes to.
pub(in crate::session) fn report_manifest(is_contributions_changed: bool, notices: &[String]) {
    if is_contributions_changed {
        println!("Swapping the changed contributions");
    }
    for notice in notices {
        println!("Manifest {notice}");
    }
}

fn report(installed: &Installed, root: &Path, settings: &Settings) -> Result<()> {
    report_manifest(installed.is_contributions_changed, &installed.notices);
    if let Some(id) = &installed.renamed {
        println!("Handing over to {id}, a new extension: global state, secrets and settings kept under the old id do not follow");
    }
    let is_checked = installed.is_manifest_changed || installed.is_contributions_changed;
    if is_checked {
        let entrypoints = Some(settings.entrypoints_folder.as_path());
        for problem in manifest::all_problems(root, entrypoints)? {
            println!("Manifest {}: {}", problem.severity, problem.message);
        }
    }
    if installed.loader == LoaderChange::NotRunning {
        println!("Pending until you reload the window: the changed loader");
    }
    if installed.is_bootstrap_changed() {
        println!("Pending until you reload the window: the changed loader bootstrap");
    }
    Ok(())
}

fn try_sync(options: &Options, answer: &Answer, sync: Sync) -> Result<bool> {
    // The task said why it has none
    let Some(loader) = &answer.loader else {
        return Ok(false);
    };
    let installed = install(&Install {
        root: &options.root,
        extensions_dir: &options.extensions_dir,
        loader,
        runtime_folder: &answer.settings.runtime_folder,
        companion_files: &answer.settings.companion_files,
        is_lazy_activation: answer.settings.is_lazy_activation,
    })?;
    let is_restart_needed = sync.is_restart_needed || installed.is_resolution_changed;
    let settings = &answer.settings;
    let name = match installed.loader {
        LoaderChange::Replaced => Some(&settings.replace_signal),
        LoaderChange::Reconfigured => Some(&settings.reconfigure_signal),
        LoaderChange::NotRunning | LoaderChange::Same => {
            is_restart_needed.then_some(&settings.reconfigure_signal)
        }
    };
    if let Some(name) = name {
        let change = (installed.loader == LoaderChange::Replaced).then_some(Change {
            modules: &installed.changed_modules,
            is_restart_needed,
        });
        signal(&installed, loader, settings, name, change.as_ref())?;
    }
    report(&installed, &options.root, &answer.settings)?;
    Ok(true)
}

/// Brings the installed copy up to date; returns whether it is, which a failure, such as an
/// extension not installed yet, leaves to the next change to try again.
pub(in crate::session) fn sync(options: &Options, answer: &Answer, sync: Sync) -> bool {
    try_sync(options, answer, sync).unwrap_or_else(|error| {
        eprintln!("{error}");
        false
    })
}
