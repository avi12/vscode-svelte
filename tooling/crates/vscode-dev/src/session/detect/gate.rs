//! Which edits can change the installed copy of the extension. Bringing it up to date compares the
//! runtime, the manifest and every file it contributes, so it runs only when one of them can
//! differ: the host modules and the webviews take their own edits.

use std::path::{Path, PathBuf};

use crate::install::is_runtime_source;
use crate::support::names::TYPESCRIPT_EXTENSION;
use crate::tasks::answer::Settings;

/// What VS Code can contribute no file of: only the extension's own code, which the servers swap.
const CODE_EXTENSIONS: [&str; 3] = [TYPESCRIPT_EXTENSION, "tsx", "svelte"];

fn is_code(file: &Path) -> bool {
    file.extension()
        .is_some_and(|found| CODE_EXTENSIONS.iter().any(|code| found == *code))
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
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| {
                    settings
                        .module_extensions
                        .iter()
                        .any(|extension| name.ends_with(extension.as_str()))
                });
            found.extend(is_module.then_some(path));
            continue;
        }
        let page = path.join(&settings.page_entry);
        if page.is_file() {
            has_pages = true;
            found.push(page);
        }
        let modules = settings.folder_entries.iter().map(|name| path.join(name));
        found.extend(modules.filter(|module| module.is_file()));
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

    /// Notes an edited file. A module of vscode-svelte's runtime is code too, but the installed
    /// copy is made from it.
    pub(crate) fn note(&mut self, file: &Path) {
        self.is_forced |= !is_code(file) || is_runtime_source(file);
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

    use crate::session::detect::gate::{entrypoints, SyncGate};
    use crate::tasks::answer::Settings;

    #[test]
    fn a_folder_entrypoint_of_one_extension_host_counts() -> std::io::Result<()> {
        let root = tempfile::tempdir()?;
        let folder = root.path().join("chat");
        std::fs::create_dir(&folder)?;
        std::fs::write(folder.join("index.web.ts"), "")?;
        std::fs::write(folder.join("helper.ts"), "")?;
        let mut settings = Settings::sample(root.path(), None);
        settings.entrypoints_folder = root.path().to_path_buf();
        assert_eq!(entrypoints(&settings).0, [folder.join("index.web.ts")]);
        Ok(())
    }

    #[test]
    fn not_for_the_extensions_own_code() {
        let mut gate = SyncGate::new("a");
        gate.note(Path::new("host.ts"));
        gate.note(Path::new("Panel.svelte"));
        assert!(!gate.take("a"));
    }

    #[test]
    fn a_module_of_the_runtime_is_the_installed_copys_source() {
        let mut gate = SyncGate::new("a");
        gate.note(&crate::support::framework::folder().join("src/runtime/live/a.ts"));
        assert!(gate.take("a"));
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
