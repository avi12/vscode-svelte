//! The files the host modules read from the extension's own folder: copied into the running one,
//! then announced, so what names one runs again and reads the new content.

use std::collections::BTreeSet;
use std::path::PathBuf;

use crate::command::Options;
use crate::install::{self, Shipped, IGNORE_FILE};
use crate::support::error::Result;
use crate::tasks::answer::Settings;
use crate::watching::contents::files_under;

/// The changed files not delivered yet.
#[derive(Debug, Default)]
pub(in crate::session) struct Assets(BTreeSet<PathBuf>);

impl Assets {
    /// Hands `copy` what changed with what no earlier try delivered, which is kept when it fails.
    fn take(&mut self, changed: &[PathBuf], copy: impl FnOnce(&[PathBuf]) -> Result<()>) {
        self.0.extend(changed.iter().cloned());
        let files: Vec<PathBuf> = self.0.iter().cloned().collect();
        match copy(&files) {
            Ok(()) => self.0.clear(),
            Err(error) => eprintln!("{error}"),
        }
    }

    /// Delivers those of `changed` the host modules may read. A failure, such as an extension not
    /// installed yet, is said and left to the next change.
    pub(in crate::session) fn deliver(
        &mut self,
        options: &Options,
        settings: &Settings,
        changed: &[PathBuf],
    ) {
        self.take(changed, |files| try_deliver(options, settings, files));
    }
}

fn try_deliver(options: &Options, settings: &Settings, changed: &[PathBuf]) -> Result<()> {
    let folder = install::running_folder(&options.root, &options.extensions_dir, options.is_web)?;
    let shipped = Shipped {
        root: &options.root,
        folder: &folder,
        public_folder: &settings.public_folder,
        entrypoints_folder: &settings.entrypoints_folder,
    };
    // Other patterns may let in files that did not change
    let is_ignore_change = changed.contains(&options.root.join(IGNORE_FILE));
    let all = is_ignore_change.then(|| files_under(&options.root));
    let copied = shipped.mirror(all.as_deref().unwrap_or(changed))?;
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

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::Assets;
    use crate::support::error::Error;

    #[test]
    fn keeps_what_it_could_not_deliver_for_the_next_change() {
        let mut assets = Assets::default();
        let (first, second) = (PathBuf::from("a"), PathBuf::from("b"));
        assets.take(std::slice::from_ref(&first), |_| {
            Err(Error::Failed("copying"))
        });
        let mut seen = Vec::new();
        assets.take(std::slice::from_ref(&second), |files| {
            seen = files.to_vec();
            Ok(())
        });
        assert_eq!(seen, [first, second]);
        assets.take(&[], |files| {
            assert_eq!(files, <[PathBuf; 0]>::default());
            Ok(())
        });
    }
}
