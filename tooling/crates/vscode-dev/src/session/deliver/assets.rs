//! The files the host modules read from the extension's own folder: copied into the running one,
//! then announced, so what names one runs again and reads the new content.

use std::path::PathBuf;

use crate::command::Options;
use crate::install::{self, Shipped};
use crate::support::error::Result;
use crate::tasks::answer::Settings;

fn try_deliver(options: &Options, settings: &Settings, changed: &[PathBuf]) -> Result<()> {
    let folder = install::running_folder(&options.root, &options.extensions_dir, options.is_web)?;
    let shipped = Shipped {
        root: &options.root,
        folder: &folder,
        public_folder: &settings.public_folder,
        entrypoints_folder: &settings.entrypoints_folder,
    };
    let copied = shipped.mirror(changed)?;
    if copied.is_empty() {
        return Ok(());
    }
    let names = &settings.companion_files;
    install::announce(&folder, &copied, names, &names.assets)?;
    println!("Updated in the running extension: {}", summary(&copied));
    Ok(())
}

/// The first few of `files`, and how many more there are.
fn summary(files: &[String]) -> String {
    const SHOWN: usize = 5;
    let shown: Vec<&str> = files.iter().take(SHOWN).map(String::as_str).collect();
    let more = files.len().saturating_sub(shown.len());
    let list = shown.join(", ");
    if more == 0 {
        return list;
    }
    format!("{list} and {more} more")
}

/// Delivers those of `changed` the host modules may read. A failure, such as an extension not
/// installed yet, is said and left to the next change.
pub(in crate::session) fn deliver(options: &Options, settings: &Settings, changed: &[PathBuf]) {
    if let Err(error) = try_deliver(options, settings, changed) {
        eprintln!("{error}");
    }
}
