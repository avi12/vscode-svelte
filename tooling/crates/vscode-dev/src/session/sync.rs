//! Bringing the installed copy up to date, and saying what waits for a reload the user chooses.
//! Nothing here reloads a window or restarts the extension host: the running loader takes new
//! options and a new module runner live, by the signal.

use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::check::manifest;
use crate::command::Options;
use crate::install::{install, Install, Installed, LoaderChange};
use crate::support::error::{Error, Result};
use crate::tasks::answer::{Answer, Loader, Settings};

/// What a batch asks of the installed copy.
#[derive(Debug, Clone, Copy)]
pub(super) struct Sync {
    /// Whether the host modules must start anew whatever changed.
    pub(super) is_restart_needed: bool,
}

/// Hands the running loader its options, which it takes with a fresh module runner.
fn signal(installed: &Installed, loader: &Loader, settings: &Settings, name: &str) -> Result<()> {
    let Some(folder) = installed.entry.parent() else {
        return Ok(());
    };
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_millis());
    let options = serde_json::to_string(&loader.options).map_err(Error::Encode)?;
    let file = folder.join(&settings.signal_file);
    let text = format!("{name} {millis}\n{options}");
    fs::write(&file, text).map_err(Error::on("cannot write", &file))
}

fn report(installed: &Installed, root: &Path, settings: &Settings) -> Result<()> {
    if installed.is_contributions_changed {
        println!("Swapping the changed contributions");
    }
    if installed.is_manifest_changed {
        println!("Pending until you reload the window: the changed manifest of the extension");
    }
    if installed.is_rename_pending {
        println!("Pending until you reinstall the extension: its new name or publisher");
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
    })?;
    let settings = &answer.settings;
    let name = match installed.loader {
        LoaderChange::Replaced => Some(&settings.replace_signal),
        LoaderChange::Reconfigured => Some(&settings.reconfigure_signal),
        LoaderChange::NotRunning | LoaderChange::Same => sync
            .is_restart_needed
            .then_some(&settings.reconfigure_signal),
    };
    if let Some(name) = name {
        signal(&installed, loader, settings, name)?;
    }
    report(&installed, &options.root, &answer.settings)?;
    Ok(true)
}

/// Brings the installed copy up to date; returns whether it is, which a failure, such as an
/// extension not installed yet, leaves to the next change to try again.
pub(super) fn sync(options: &Options, answer: &Answer, sync: Sync) -> bool {
    try_sync(options, answer, sync).unwrap_or_else(|error| {
        eprintln!("{error}");
        false
    })
}
