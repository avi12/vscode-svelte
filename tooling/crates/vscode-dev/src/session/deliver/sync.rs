//! Bringing the installed copy up to date, and saying what waits for a reload the user chooses.
//! Nothing here reloads a window or restarts the extension host: the running loader takes new
//! options and a new module runner live, by the signal.

use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::check::manifest;
use crate::command::Options;
use crate::install::{enable_proposed_api, install, Install, Installed, LoaderChange};
use crate::session::deliver::reader::format_for;
use crate::session::deliver::signal::{Change, RestartReason, Signal};
use crate::support::error::{Error, Result};
use crate::tasks::answer::{Answer, Loader, Settings};

/// What a batch asks of the installed copy.
#[derive(Debug, Clone, Copy)]
pub(in crate::session) struct Sync {
    /// Whether the host modules must start anew whatever changed.
    pub(in crate::session) is_restart_needed: bool,
}

/// Hands the running loader its options, and what changed of its runtime.
fn signal(
    installed: &Installed,
    loader: &Loader,
    settings: &Settings,
    name: &str,
    change: Option<Change<'_>>,
) -> Result<()> {
    let Some(folder) = installed.entry.parent() else {
        return Ok(());
    };
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| {
            u64::try_from(since.as_millis()).unwrap_or(u64::MAX)
        });
    let text = Signal {
        name,
        millis,
        options: &loader.options,
        change,
    };
    let file = folder.join(&settings.signal_file);
    let text = text.render(format_for(&file))?;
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
    let is_loader_idle = installed.loader == LoaderChange::NotRunning;
    if is_loader_idle {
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
        extensions_directory: &options.extensions_directory,
        loader,
        runtime_folder: &answer.settings.runtime_folder,
        companion_files: &answer.settings.companion_files,
        is_lazy_activation: answer.settings.is_lazy_activation,
    })?;
    if let Some(notice) = enable_proposed_api(options, &installed)? {
        println!("{notice}");
    }
    let reason = restart_reason(sync.is_restart_needed, installed.is_resolution_changed);
    let settings = &answer.settings;
    let name = match installed.loader {
        LoaderChange::Replaced => Some(&settings.replace_signal),
        LoaderChange::Reconfigured => Some(&settings.reconfigure_signal),
        LoaderChange::NotRunning | LoaderChange::Same => {
            reason.map(|_| &settings.reconfigure_signal)
        }
    };
    if let Some(name) = name {
        let is_replaced = installed.loader == LoaderChange::Replaced;
        let change = is_replaced.then(|| Change::new(&installed.changed_modules, reason));
        signal(&installed, loader, settings, name, change)?;
    }
    report(&installed, &options.root, &answer.settings)?;
    Ok(true)
}

/// Why the host modules start anew, none for a swap. Only what the batch asks and how the
/// installed copy resolves decide it: never what the host is doing, so an operation in flight
/// is never a reason to restart, and never a reason not to swap.
pub(in crate::session) fn restart_reason(
    is_restart_needed: bool,
    is_resolution_changed: bool,
) -> Option<RestartReason> {
    if is_restart_needed {
        return Some(RestartReason::Requested);
    }
    is_resolution_changed.then_some(RestartReason::ResolutionChanged)
}

/// Brings the installed copy up to date; returns whether it is, which a failure, such as an
/// extension not installed yet, leaves to the next change to try again.
pub(in crate::session) fn sync(options: &Options, answer: &Answer, sync: Sync) -> bool {
    try_sync(options, answer, sync).unwrap_or_else(|error| {
        eprintln!("{error}");
        false
    })
}
