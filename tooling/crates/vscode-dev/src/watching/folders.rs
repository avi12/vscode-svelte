//! The watched folders, which follow the configuration: one named after `dev` started is watched
//! from then on, and one no longer named is let go.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::mpsc::Sender;

use notify::event::{EventKind, Flag};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};

use crate::support::error::{Error, Result};

/// What a watcher saw.
#[derive(Debug)]
pub(crate) enum Seen {
    Paths(Vec<PathBuf>),
    /// Events were lost, so everything has to be looked at.
    Unknown,
}

/// Watches `folder`, sending what `to_message` makes of each change; `None` sends nothing.
pub(crate) fn watch<T: Send + 'static>(
    folder: &Path,
    mode: RecursiveMode,
    sender: Sender<T>,
    to_message: impl Fn(Seen) -> Option<T> + Send + 'static,
) -> Result<RecommendedWatcher> {
    let watch_error = |source| Error::Watch {
        path: folder.to_path_buf(),
        source,
    };
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        let seen = match event {
            Ok(event) if event.flag() == Some(Flag::Rescan) => Seen::Unknown,
            Ok(event) if matches!(event.kind, EventKind::Access(_)) => return,
            Ok(event) => Seen::Paths(event.paths),
            Err(error) => {
                eprintln!("vscode-dev: watcher: {error}");
                return;
            }
        };
        if let Some(message) = to_message(seen) {
            // The receiver is gone only while the program ends
            let _ = sender.send(message);
        }
    })
    .map_err(watch_error)?;
    watcher.watch(folder, mode).map_err(watch_error)?;
    Ok(watcher)
}

/// Recursive watchers of a set of folders that changes.
pub(crate) struct Folders<T> {
    watchers: BTreeMap<PathBuf, RecommendedWatcher>,
    sender: Sender<T>,
    to_message: fn(Seen) -> T,
}

impl<T: Send + 'static> Folders<T> {
    pub(crate) fn new(sender: Sender<T>, to_message: fn(Seen) -> T) -> Self {
        Self {
            watchers: BTreeMap::new(),
            sender,
            to_message,
        }
    }

    /// Watches each folder that exists and is not watched yet, and lets go of those not named.
    pub(crate) fn update(&mut self, folders: &[PathBuf]) {
        self.watchers.retain(|folder, _| folders.contains(folder));
        for folder in folders {
            let is_new = !self.watchers.contains_key(folder) && folder.is_dir();
            if !is_new {
                continue;
            }
            let to_message = self.to_message;
            let sender = self.sender.clone();
            let made = move |seen| Some(to_message(seen));
            match watch(folder, RecursiveMode::Recursive, sender, made) {
                Ok(watcher) => {
                    self.watchers.insert(folder.clone(), watcher);
                }
                Err(error) => eprintln!("{error}"),
            }
        }
    }

    /// The folders watched now.
    pub(crate) fn watched(&self) -> impl Iterator<Item = &PathBuf> {
        self.watchers.keys()
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::sync::mpsc;
    use std::time::Duration;

    use crate::watching::folders::Folders;

    #[test]
    fn watches_a_folder_named_later_and_lets_go_of_one_no_longer_named() -> std::io::Result<()> {
        let base = tempfile::tempdir()?;
        let named = base.path().join("named-later");
        fs::create_dir(&named)?;
        let (sender, changes) = mpsc::channel();
        let mut folders = Folders::new(sender, |_| ());
        folders.update(&[base.path().join("missing")]);
        assert_eq!(folders.watched().count(), 0);
        folders.update(std::slice::from_ref(&named));
        assert_eq!(folders.watched().collect::<Vec<_>>(), [&named]);
        fs::write(named.join("a.ts"), "1")?;
        assert!(changes.recv_timeout(Duration::from_secs(5)).is_ok());
        folders.update(&[]);
        assert_eq!(folders.watched().count(), 0);
        Ok(())
    }
}
