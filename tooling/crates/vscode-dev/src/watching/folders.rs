//! The watched folders, which follow the configuration: one named after `dev` started is watched
//! from then on, and one no longer named is let go.

use std::collections::{BTreeMap, BTreeSet};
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

/// What an event amounts to; nothing for one that changed no file. A rename arrives as a pair of
/// paths and a write as several events, so each path is named once. An error loses events, so it
/// is as unknown as an overflow: the files are looked at again, and their contents decide.
fn seen_of(event: notify::Result<notify::Event>) -> Option<Seen> {
    match event {
        Ok(event) if event.flag() == Some(Flag::Rescan) => Some(Seen::Unknown),
        Ok(event) if matches!(event.kind, EventKind::Access(_)) => None,
        Ok(mut event) => {
            let mut named = BTreeSet::new();
            event.paths.retain(|path| named.insert(path.clone()));
            Some(Seen::Paths(event.paths))
        }
        Err(error) => {
            eprintln!("vscode-dev: watcher: {error}");
            Some(Seen::Unknown)
        }
    }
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
        let Some(seen) = seen_of(event) else {
            return;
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
        let named: BTreeSet<&PathBuf> = folders.iter().collect();
        self.watchers.retain(|folder, _| named.contains(folder));
        for folder in named {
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
    use std::path::PathBuf;
    use std::sync::mpsc;
    use std::time::Duration;

    use notify::event::{CreateKind, Flag, ModifyKind, RenameMode};
    use notify::{Event, EventKind};

    use crate::watching::folders::{seen_of, Folders, Seen};

    fn paths(event: Event) -> Vec<PathBuf> {
        match seen_of(Ok(event)) {
            Some(Seen::Paths(found)) => found,
            other => panic!("expected paths, got {other:?}"),
        }
    }

    /// A recorded sequence, replayed: a rename pair, a write seen twice, a read, an overflow and an
    /// error.
    #[test]
    fn replayed_events_name_each_path_once_and_a_loss_is_unknown() {
        let (from, to) = (PathBuf::from("a.ts"), PathBuf::from("b.ts"));
        let rename = Event::new(EventKind::Modify(ModifyKind::Name(RenameMode::Both)))
            .add_path(from.clone())
            .add_path(to.clone());
        assert_eq!(paths(rename), [from.clone(), to]);
        let duplicated = Event::new(EventKind::Create(CreateKind::File))
            .add_path(from.clone())
            .add_path(from.clone());
        assert_eq!(paths(duplicated), std::slice::from_ref(&from));
        let read = Event::new(EventKind::Access(notify::event::AccessKind::Any)).add_path(from);
        assert!(seen_of(Ok(read)).is_none());
        let overflow = Event::new(EventKind::Other).set_flag(Flag::Rescan);
        assert!(matches!(seen_of(Ok(overflow)), Some(Seen::Unknown)));
        let lost = notify::Error::generic("buffer full");
        assert!(matches!(seen_of(Err(lost)), Some(Seen::Unknown)));
    }

    #[test]
    fn a_folder_named_twice_is_watched_once() -> std::io::Result<()> {
        let base = tempfile::tempdir()?;
        let (sender, _changes) = mpsc::channel();
        let mut folders = Folders::new(sender, |_| ());
        let named = base.path().to_path_buf();
        folders.update(&[named.clone(), named.clone()]);
        assert_eq!(folders.watched().collect::<Vec<_>>(), [&named]);
        Ok(())
    }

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
