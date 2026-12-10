//! The files the host modules read from the extension's own folder: copied into the running one,
//! then announced, so what names one runs again and reads the new content.

use std::path::{Path, PathBuf};

use crate::command::Options;
use crate::install::{self, Shipped, IGNORE_FILE};
use crate::session::deliver::delivery::{plan_delivery, Delivery, Installed, Observed, Pending};
use crate::support::error::Result;
use crate::tasks::answer::Settings;
use crate::watching::contents::files_under;

/// The changed files the host modules may read, and what was handed over of them.
#[derive(Debug, Default)]
pub(in crate::session) struct Assets {
    pending: Pending,
    installed: Installed,
}

impl Assets {
    /// Delivers those of `changed` the host modules may read, with what no earlier try delivered.
    /// A failure, such as an extension not installed yet, is said and left to the next change.
    pub(in crate::session) fn deliver(
        &mut self,
        options: &Options,
        settings: &Settings,
        changed: &[PathBuf],
    ) {
        let Self { pending, installed } = self;
        take(pending, changed, |files| {
            try_deliver(options, settings, installed, files)
        });
    }
}

/// Hands `copy` what changed with what no earlier try delivered, which is kept when it fails.
fn take(pending: &mut Pending, changed: &[PathBuf], copy: impl FnOnce(&[PathBuf]) -> Result<()>) {
    let files = pending.queue(changed);
    match copy(&files) {
        Ok(()) => pending.delivered(),
        Err(error) => eprintln!("{error}"),
    }
}

fn try_deliver(
    options: &Options,
    settings: &Settings,
    installed: &mut Installed,
    changed: &[PathBuf],
) -> Result<()> {
    let folder =
        install::running_folder(&options.root, &options.extensions_directory, options.is_web)?;
    installed.follow(&folder);
    let ignore_file = options.root.join(IGNORE_FILE);
    let observed: Vec<Observed<'_>> = changed
        .iter()
        .map(|file| Observed::read(file, &ignore_file))
        .collect();
    let files: Vec<PathBuf> = match plan_delivery(&observed, installed) {
        Delivery::Nothing => return Ok(()),
        Delivery::Mirror(files) => files.into_iter().map(Path::to_path_buf).collect(),
        // Other patterns may let in files that did not change
        Delivery::MirrorAll => {
            installed.forget();
            files_under(&options.root)
        }
    };
    let shipped = Shipped {
        root: &options.root,
        folder: &folder,
        public_folder: &settings.public_folder,
        entrypoints_folder: &settings.entrypoints_folder,
    };
    let copied = shipped.mirror(&files)?;
    installed.record(&observed);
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
    let is_all_shown = more == 0;
    if is_all_shown {
        return list;
    }
    format!("{list} and {more} more")
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use crate::session::deliver::assets::take;
    use crate::session::deliver::delivery::Pending;
    use crate::support::error::Error;

    #[test]
    fn keeps_what_it_could_not_deliver_for_the_next_change() {
        let mut pending = Pending::default();
        let (first, second) = (PathBuf::from("a"), PathBuf::from("b"));
        take(&mut pending, std::slice::from_ref(&first), |_| {
            Err(Error::Failed("copying"))
        });
        let mut seen = Vec::new();
        take(&mut pending, std::slice::from_ref(&second), |files| {
            seen = files.to_vec();
            Ok(())
        });
        assert_eq!(seen, [first, second]);
        take(&mut pending, &[], |files| {
            assert_eq!(files, <[PathBuf; 0]>::default());
            Ok(())
        });
    }
}
