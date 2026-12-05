//! Which edits can change the installed copy of the extension. Bringing it up to date compares the
//! runtime, the manifest and every file it contributes, so it runs only when one of them can
//! differ: the host modules and the webviews take their own edits.

use std::path::{Path, PathBuf};

use crate::tasks::answer::Settings;

/// What VS Code can contribute no file of: only the extension's own code, which the servers swap.
const CODE_EXTENSIONS: [&str; 2] = ["ts", "svelte"];
/// A folder entrypoint's module, besides its page's entry.
const FOLDER_ENTRY: &str = "index.ts";
const MODULE_EXTENSION: &str = "ts";

fn is_code(file: &Path) -> bool {
    file.extension()
        .is_some_and(|found| CODE_EXTENSIONS.iter().any(|code| found == *code))
}

/// Whether `file` can be part of a host module, which may declare what the manifest holds.
pub(super) fn is_module(file: &Path) -> bool {
    file.extension()
        .is_some_and(|name| name == MODULE_EXTENSION)
}

/// The entrypoint files, which the loader and the pages' server are set up for, and whether any is
/// a page.
pub(crate) fn entrypoints(settings: &Settings) -> (Vec<PathBuf>, bool) {
    let mut found = Vec::new();
    let mut has_pages = false;
    let entries = std::fs::read_dir(&settings.entrypoints_folder);
    for entry in entries.into_iter().flatten().flatten() {
        let path = entry.path();
        if !path.is_dir() {
            let is_module = path
                .extension()
                .is_some_and(|name| name == MODULE_EXTENSION);
            found.extend(is_module.then_some(path));
            continue;
        }
        let page = path.join(&settings.page_entry);
        if page.is_file() {
            has_pages = true;
            found.push(page);
        }
        let index = path.join(FOLDER_ENTRY);
        found.extend(index.is_file().then_some(index));
    }
    found.sort();
    (found, has_pages)
}

/// Collects what was edited since the last look, and says then whether the installed copy can
/// differ. `Key` is what else it is made from: the configuration and the entrypoints.
pub(crate) struct SyncGate<Key> {
    last: Key,
    is_forced: bool,
}

impl<Key: PartialEq> SyncGate<Key> {
    pub(crate) const fn new(last: Key) -> Self {
        Self {
            last,
            is_forced: false,
        }
    }

    /// Notes an edited file.
    pub(crate) fn note(&mut self, file: &Path) {
        self.is_forced |= !is_code(file);
    }

    /// For a change with no file, or a sync that failed.
    pub(crate) fn force(&mut self) {
        self.is_forced = true;
    }

    /// The answer for what was noted, which starts the next batch.
    pub(crate) fn take(&mut self, key: Key) -> bool {
        let is_needed = std::mem::take(&mut self.is_forced) || key != self.last;
        self.last = key;
        is_needed
    }
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use crate::session::gate::SyncGate;

    #[test]
    fn not_for_the_extensions_own_code() {
        let mut gate = SyncGate::new("a");
        gate.note(Path::new("host.ts"));
        gate.note(Path::new("Panel.svelte"));
        assert!(!gate.take("a"));
    }

    #[test]
    fn when_the_configuration_or_the_entrypoints_differ() {
        assert!(SyncGate::new("a").take("b"));
    }

    #[test]
    fn after_a_file_vs_code_may_read_or_when_forced_once() {
        let mut gate = SyncGate::new("a");
        gate.note(Path::new("package.json"));
        assert!(gate.take("a"));
        assert!(!gate.take("a"));
        gate.force();
        assert!(gate.take("a"));
    }
}
