//! Which edits can change what the host entrypoints declare of the manifest. Reading that takes a
//! bundle of all of them, so it runs only for a file the last one was made from, another set of
//! entrypoints, or after a failure.

use std::collections::BTreeSet;
use std::path::PathBuf;

#[derive(Debug, Default)]
pub(in crate::session) struct DeclarationsGate {
    /// The files of the last bundle; `None` until one succeeds.
    inputs: Option<BTreeSet<PathBuf>>,
    entrypoints: Vec<PathBuf>,
}

impl DeclarationsGate {
    /// Whether the declarations are to be read after `changed`, with the entrypoints as they are.
    /// A yes stands until [`Self::record`] takes the files of a bundle.
    pub(in crate::session) fn is_wanted(
        &mut self,
        changed: &[PathBuf],
        entrypoints: Vec<PathBuf>,
    ) -> bool {
        let is_entrypoints_change = entrypoints != self.entrypoints;
        if is_entrypoints_change {
            self.entrypoints = entrypoints;
            self.forget();
        }
        let is_wanted = self
            .inputs
            .as_ref()
            .is_none_or(|inputs| changed.iter().any(|file| inputs.contains(file)));
        if is_wanted {
            self.forget();
        }
        is_wanted
    }

    /// The files of the last bundle.
    pub(in crate::session) fn inputs(&self) -> impl Iterator<Item = &PathBuf> {
        self.inputs.iter().flatten()
    }

    /// Takes the files of the bundle just made, `None` when it failed.
    pub(in crate::session) fn record(&mut self, inputs: Option<Vec<PathBuf>>) {
        self.inputs = inputs.map(BTreeSet::from_iter);
    }

    /// For a change of what the bundle is made with, which no file of it shows.
    pub(in crate::session) fn forget(&mut self) {
        self.inputs = None;
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use crate::session::detect::declared::DeclarationsGate;

    fn files(names: &[&str]) -> Vec<PathBuf> {
        names.iter().map(PathBuf::from).collect()
    }

    fn bundled() -> DeclarationsGate {
        let mut gate = DeclarationsGate::default();
        assert!(gate.is_wanted(&[], files(&["host.ts"])));
        gate.record(Some(files(&["host.ts", "words.json"])));
        gate
    }

    #[test]
    fn only_for_a_file_of_the_bundle() {
        let mut gate = bundled();
        let entrypoints = || files(&["host.ts"]);
        assert!(!gate.is_wanted(&files(&["main.ts", "host.test.ts"]), entrypoints()));
        // Edited, deleted and renamed files are all named as changed
        assert!(gate.is_wanted(&files(&["words.json"]), entrypoints()));
    }

    #[test]
    fn when_the_entrypoints_differ() {
        assert!(bundled().is_wanted(&[], files(&["host.ts", "other.ts"])));
        assert!(bundled().is_wanted(&[], files(&[])));
    }

    #[test]
    fn until_a_bundle_succeeds() {
        let mut gate = bundled();
        let entrypoints = || files(&["host.ts"]);
        assert!(gate.is_wanted(&files(&["host.ts"]), entrypoints()));
        // No answer came, or one of a failure
        assert!(gate.is_wanted(&files(&["main.ts"]), entrypoints()));
        gate.record(None);
        assert!(gate.is_wanted(&files(&["main.ts"]), entrypoints()));
        gate.record(Some(files(&["host.ts"])));
        assert!(!gate.is_wanted(&files(&["main.ts"]), entrypoints()));
        gate.forget();
        assert!(gate.is_wanted(&[], entrypoints()));
    }
}
