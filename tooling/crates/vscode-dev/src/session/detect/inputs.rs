//! What the loop reads of the extension itself, in process: the installed dependencies and what the
//! configuration is made from.

use std::path::Path;

use crate::watching::contents::hash;

/// The lockfiles of the package managers, whose change means the installed dependencies changed.
const LOCKFILES: [&str; 5] = [
    "bun.lock",
    "bun.lockb",
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
];

/// The nearest folder at or above `folder` with a lockfile, such as a workspace's root.
pub(crate) fn lockfile_folder(folder: &Path) -> Option<&Path> {
    folder
        .ancestors()
        .find(|found| LOCKFILES.iter().any(|name| found.join(name).is_file()))
}

pub(crate) fn is_lockfile(file: &Path) -> bool {
    file.file_name()
        .is_some_and(|found| LOCKFILES.iter().any(|name| found == *name))
}

/// The lockfiles' contents: a tool that only opens one reports a change too, so they decide.
pub(crate) fn dependencies(root: &Path) -> Vec<Option<u64>> {
    [Some(root), lockfile_folder(root)]
        .into_iter()
        .flatten()
        .flat_map(|folder| LOCKFILES.map(|name| hash(&folder.join(name))))
        .collect()
}

/// The configuration's fingerprint, followed into the files it takes values from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Fingerprint(pub(crate) Option<u64>);

/// The fingerprint now: empty without a configuration file, and `previous` while a source does not
/// parse.
pub(crate) fn fingerprint(root: &Path, config: &Path, previous: Fingerprint) -> Fingerprint {
    if !config.exists() {
        return Fingerprint(None);
    }
    match vscode_hot::config_fingerprint(root, config) {
        Ok(found) => Fingerprint(Some(found)),
        Err(error) => {
            eprintln!("{error}");
            previous
        }
    }
}
