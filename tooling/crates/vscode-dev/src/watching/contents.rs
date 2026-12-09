//! Hashes of files' contents: Windows reports a change for a file a tool only read.

use std::collections::btree_map::Entry;
use std::collections::BTreeMap;
use std::fs::File;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use rayon::prelude::*;
use vscode_sources::NODE_MODULES;
use xxhash_rust::xxh3::Xxh3;

use crate::support::names::GIT_FOLDER;

/// Folders whose changes are no change of the extension's sources.
const IGNORED_FOLDERS: [&str; 2] = [GIT_FOLDER, NODE_MODULES];

/// Whether a path below a watched folder lies in one that is not looked at.
pub(crate) fn is_ignored(relative: &Path) -> bool {
    relative
        .components()
        .any(|part| IGNORED_FOLDERS.iter().any(|name| part.as_os_str() == *name))
}

/// A hasher the bytes of a file are copied into, through the standard library's own buffer, so
/// hashing a file allocates nothing and a large file is never held whole.
struct Hashing(Xxh3);

impl Write for Hashing {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.0.update(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// The hash of a file's bytes; `None` for what is no readable file.
pub(crate) fn hash(file: &Path) -> Option<u64> {
    let mut reader = File::open(file).ok()?;
    let mut hashing = Hashing(Xxh3::new());
    io::copy(&mut reader, &mut hashing).ok()?;
    Some(hashing.0.digest())
}

/// The hashes of the readable ones of `files`, each hashed in parallel.
fn hashes(files: impl IntoIterator<Item = PathBuf>) -> Vec<(PathBuf, u64)> {
    let files: Vec<PathBuf> = files.into_iter().collect();
    files
        .into_par_iter()
        .filter_map(|file| hash(&file).map(|found| (file, found)))
        .collect()
}

/// Every file at or under `folder`, in no ignored folder below it; none when it is missing.
pub(crate) fn files_under(folder: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    let mut pending = vec![folder.to_path_buf()];
    while let Some(next) = pending.pop() {
        let Ok(entries) = std::fs::read_dir(&next) else {
            if next.is_file() {
                files.push(next);
            }
            continue;
        };
        for entry in entries.flatten() {
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if !kind.is_dir() {
                files.push(entry.path());
                continue;
            }
            let name = entry.file_name();
            if !is_ignored(Path::new(&name)) {
                pending.push(entry.path());
            }
        }
    }
    files
}

/// The hashes of the files last seen.
#[derive(Debug, Default)]
pub(crate) struct Contents(BTreeMap<PathBuf, u64>);

impl Contents {
    pub(crate) fn snapshot(files: impl IntoIterator<Item = PathBuf>) -> Self {
        Self(hashes(files).into_iter().collect())
    }

    /// Takes the files as they are now; returns which were added, changed or removed.
    pub(crate) fn replace(&mut self, files: impl IntoIterator<Item = PathBuf>) -> Vec<PathBuf> {
        let next = Self::snapshot(files);
        let added_or_changed = next
            .0
            .iter()
            .filter(|(file, found)| self.0.get(*file) != Some(*found));
        let removed = self.0.keys().filter(|file| !next.0.contains_key(*file));
        let changed = added_or_changed
            .map(|(file, _)| file)
            .chain(removed)
            .cloned()
            .collect();
        *self = next;
        changed
    }

    fn holds_below(&self, folder: &Path) -> bool {
        self.0
            .range(folder.to_path_buf()..)
            .next()
            .is_some_and(|(file, _)| file.starts_with(folder))
    }

    /// Forgets `path` and what was below it; returns what was forgotten.
    fn forget(&mut self, path: &Path) -> Vec<PathBuf> {
        let gone: Vec<PathBuf> = self
            .0
            .range(path.to_path_buf()..)
            .map(|(file, _)| file)
            .take_while(|file| file.starts_with(path))
            .cloned()
            .collect();
        for file in &gone {
            self.0.remove(file);
        }
        gone
    }

    fn take(&mut self, file: PathBuf, found: u64) -> Option<PathBuf> {
        match self.0.entry(file) {
            Entry::Occupied(seen) if *seen.get() == found => None,
            Entry::Occupied(mut seen) => {
                seen.insert(found);
                Some(seen.key().clone())
            }
            Entry::Vacant(unseen) => {
                let file = unseen.key().clone();
                unseen.insert(found);
                Some(file)
            }
        }
    }

    /// Looks at the paths events named; returns the files whose contents differ from what was seen.
    pub(crate) fn update(&mut self, paths: impl IntoIterator<Item = PathBuf>) -> Vec<PathBuf> {
        let mut changed = Vec::new();
        let mut files = Vec::new();
        for path in paths {
            if !path.exists() {
                changed.extend(self.forget(&path));
                continue;
            }
            if path.is_file() {
                files.push(path);
                continue;
            }
            // A folder is reported for each write in it; only one that appeared is walked
            if !self.holds_below(&path) {
                files.extend(files_under(&path));
            }
        }
        let found = hashes(files);
        changed.extend(
            found
                .into_iter()
                .filter_map(|(file, found)| self.take(file, found)),
        );
        changed
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;

    const NONE: [PathBuf; 0] = [];

    use crate::watching::contents::{files_under, Contents};

    #[test]
    fn a_rewrite_of_the_same_bytes_is_no_change() -> std::io::Result<()> {
        let folder = tempfile::tempdir()?;
        let file = folder.path().join("tracked");
        let mut contents = Contents::default();
        fs::write(&file, "one")?;
        assert_eq!(contents.update([file.clone()]), std::slice::from_ref(&file));
        fs::write(&file, "one")?;
        assert_eq!(contents.update([file.clone()]), NONE);
        assert_eq!(contents.replace([file.clone()]), NONE);
        fs::remove_file(&file)?;
        assert_eq!(contents.update([file.clone()]), [file]);
        Ok(())
    }

    #[test]
    fn a_folder_that_appears_or_goes_counts_by_its_files() -> std::io::Result<()> {
        let folder = tempfile::tempdir()?;
        let nested = folder.path().join("assets");
        let file = nested.join("a.svg");
        fs::create_dir_all(nested.join("node_modules"))?;
        fs::write(&file, "<svg/>")?;
        fs::write(nested.join("node_modules/b.js"), "")?;
        assert_eq!(files_under(&nested), std::slice::from_ref(&file));
        let mut contents = Contents::default();
        assert_eq!(
            contents.update([nested.clone()]),
            std::slice::from_ref(&file)
        );
        assert_eq!(contents.update([nested.clone()]), NONE);
        fs::remove_dir_all(&nested)?;
        assert_eq!(contents.update([nested]), [file]);
        Ok(())
    }
}
