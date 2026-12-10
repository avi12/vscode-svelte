//! What of the changed files to hand the running extension: decided here from what each holds and
//! what was delivered before, performed by `assets.rs`.

use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};

use crate::watching::contents::hash;

/// One changed file as it is now.
#[derive(Debug, Clone, Copy)]
pub(in crate::session) struct Observed<'a> {
    pub(in crate::session) path: &'a Path,
    /// The hash of its bytes; `None` when it is gone or cannot be read.
    pub(in crate::session) hash: Option<u64>,
    /// Whether it holds the patterns that say which files ship, so any file may now differ.
    pub(in crate::session) is_ignore_file: bool,
}

impl<'a> Observed<'a> {
    /// Reads `path`; `ignore_file` is the one that holds the patterns.
    pub(in crate::session) fn read(path: &'a Path, ignore_file: &Path) -> Self {
        Self {
            path,
            hash: hash(path),
            is_ignore_file: path == ignore_file,
        }
    }
}

/// What the running extension was last handed, by file, so a file saved without a change is not
/// copied, announced or reported.
#[derive(Debug, Default)]
pub(in crate::session) struct Installed {
    folder: Option<PathBuf>,
    hashes: HashMap<PathBuf, u64>,
}

impl Installed {
    /// Forgets what another running folder was handed.
    pub(in crate::session) fn follow(&mut self, folder: &Path) {
        let is_followed = self.folder.as_deref() == Some(folder);
        if is_followed {
            return;
        }
        self.folder = Some(folder.to_path_buf());
        self.hashes.clear();
    }

    /// Forgets every file, which the next change hands again.
    pub(in crate::session) fn forget(&mut self) {
        self.hashes.clear();
    }

    /// Notes what `files` held when they were handed over.
    pub(in crate::session) fn record(&mut self, files: &[Observed<'_>]) {
        for file in files {
            match file.hash {
                Some(hash) => {
                    self.hashes.insert(file.path.to_path_buf(), hash);
                }
                None => {
                    self.hashes.remove(file.path);
                }
            }
        }
    }

    fn holds(&self, file: &Observed<'_>) -> bool {
        file.hash
            .is_some_and(|hash| self.hashes.get(file.path) == Some(&hash))
    }
}

/// What to do with a batch of changed files.
#[derive(Debug, PartialEq, Eq)]
pub(in crate::session) enum Delivery<'a> {
    /// Every file holds what the running extension holds.
    Nothing,
    /// Mirror these, which differ or are gone.
    Mirror(Vec<&'a Path>),
    /// Mirror every file of the extension: other patterns may let in files that did not change.
    MirrorAll,
}

/// Decides what of `changed` to deliver to what `installed` holds. A gone file is always passed
/// on, since deleting it is how it is delivered.
pub(in crate::session) fn plan_delivery<'a>(
    changed: &[Observed<'a>],
    installed: &Installed,
) -> Delivery<'a> {
    if changed.iter().any(|file| file.is_ignore_file) {
        return Delivery::MirrorAll;
    }
    let differing: Vec<&Path> = changed
        .iter()
        .filter(|file| !installed.holds(file))
        .map(|file| file.path)
        .collect();
    if differing.is_empty() {
        return Delivery::Nothing;
    }
    Delivery::Mirror(differing)
}

/// The changed files not delivered yet.
#[derive(Debug, Default, PartialEq, Eq)]
pub(in crate::session) enum Pending {
    #[default]
    Clear,
    /// Waiting for the next change, since a delivery failed.
    Undelivered(BTreeSet<PathBuf>),
}

impl Pending {
    /// Adds `changed` to what waits, and returns all of it.
    pub(in crate::session) fn queue(&mut self, changed: &[PathBuf]) -> Vec<PathBuf> {
        let mut waiting = match std::mem::take(self) {
            Self::Clear => BTreeSet::new(),
            Self::Undelivered(files) => files,
        };
        waiting.extend(changed.iter().cloned());
        let all = waiting.iter().cloned().collect();
        *self = Self::Undelivered(waiting);
        all
    }

    /// Everything queued reached the running extension.
    pub(in crate::session) fn delivered(&mut self) {
        *self = Self::Clear;
    }
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    use crate::session::deliver::delivery::{
        plan_delivery, Delivery, Installed, Observed, Pending,
    };

    /// What a file holds after an edit, and what a new one holds.
    const EDITED: u64 = 3;
    const ADDED: u64 = 4;

    fn seen(path: &str, hash: Option<u64>) -> Observed<'_> {
        Observed {
            path: Path::new(path),
            hash,
            is_ignore_file: false,
        }
    }

    #[test]
    fn a_file_that_holds_what_was_handed_is_not_delivered() {
        let mut installed = Installed::default();
        installed.follow(Path::new("running"));
        installed.record(&[seen("a", Some(1)), seen("b", Some(2))]);
        let changed = [
            seen("a", Some(1)),
            seen("b", Some(EDITED)),
            seen("c", Some(ADDED)),
        ];
        let expected = Delivery::Mirror(vec![Path::new("b"), Path::new("c")]);
        assert_eq!(plan_delivery(&changed, &installed), expected);
        assert_eq!(
            plan_delivery(&[seen("a", Some(1))], &installed),
            Delivery::Nothing
        );
    }

    #[test]
    fn a_gone_file_is_always_delivered_and_forgotten() {
        let mut installed = Installed::default();
        installed.record(&[seen("a", Some(1))]);
        let gone = [seen("a", None)];
        assert_eq!(
            plan_delivery(&gone, &installed),
            Delivery::Mirror(vec![Path::new("a")])
        );
        installed.record(&gone);
        let back = [seen("a", Some(1))];
        assert_eq!(
            plan_delivery(&back, &installed),
            Delivery::Mirror(vec![Path::new("a")])
        );
    }

    #[test]
    fn a_change_of_the_patterns_delivers_everything() {
        let installed = Installed::default();
        let ignore = Observed {
            is_ignore_file: true,
            ..seen(".vscodeignore", Some(1))
        };
        assert_eq!(plan_delivery(&[ignore], &installed), Delivery::MirrorAll);
    }

    #[test]
    fn another_running_folder_starts_from_nothing_handed() {
        let mut installed = Installed::default();
        installed.follow(Path::new("one"));
        installed.record(&[seen("a", Some(1))]);
        installed.follow(Path::new("one"));
        assert_eq!(
            plan_delivery(&[seen("a", Some(1))], &installed),
            Delivery::Nothing
        );
        installed.follow(Path::new("two"));
        assert_ne!(
            plan_delivery(&[seen("a", Some(1))], &installed),
            Delivery::Nothing
        );
    }

    #[test]
    fn pending_moves_between_clear_and_undelivered() {
        let mut pending = Pending::default();
        assert_eq!(pending, Pending::Clear);
        let (first, second) = (PathBuf::from("a"), PathBuf::from("b"));
        assert_eq!(
            pending.queue(std::slice::from_ref(&first)),
            vec![first.clone()]
        );
        assert_eq!(
            pending.queue(std::slice::from_ref(&second)),
            [first, second]
        );
        pending.delivered();
        assert_eq!(pending, Pending::Clear);
    }
}
