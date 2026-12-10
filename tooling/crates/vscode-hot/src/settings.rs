//! The extension's settings: the files whose change shapes how every module resolves or what it
//! reads. They are its tsconfig and `.env` files, and every file its tsconfig extends.

use std::collections::hash_map::DefaultHasher;
use std::ffi::{OsStr, OsString};
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::thread;

use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use vscode_sources::debounce::{gather, SETTLE};

const SIGNAL: &str = "--settings-changed";
const TSCONFIG_STEM: &str = "tsconfig";
const TSCONFIG_EXTENSION: &str = ".json";
const ENV_FILE: &str = ".env";
/// The extension of any file a tsconfig may extend.
const JSON_EXTENSION: &str = "json";

/// Whether `name` is a tsconfig or a `.env` file of any variant.
fn is_settings(name: &str) -> bool {
    let is_tsconfig = name
        .strip_prefix(TSCONFIG_STEM)
        .and_then(|rest| rest.strip_suffix(TSCONFIG_EXTENSION))
        .is_some_and(|middle| middle.is_empty() || middle.starts_with('.'));
    let is_env = name
        .strip_prefix(ENV_FILE)
        .is_some_and(|rest| rest.is_empty() || rest.starts_with('.'));
    is_tsconfig || is_env
}

/// A hash of the settings of the extension in `root`: Windows reports a change for a file a tool
/// only read, so the contents decide.
fn digest(root: &Path) -> u64 {
    let own = std::fs::read_dir(root)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|entry| entry.file_name().to_str().is_some_and(is_settings))
        .map(|entry| entry.path());
    let mut files: Vec<PathBuf> = own.chain(vscode_sources::chain(root).files).collect();
    files.sort();
    files.dedup();
    let mut hasher = DefaultHasher::new();
    for file in files {
        file.hash(&mut hasher);
        std::fs::read(&file).ok().hash(&mut hasher);
    }
    hasher.finish()
}

/// Whether an event may be of a settings file; an extended one may be any `.json` file.
fn may_be_settings(path: &Path) -> bool {
    let is_json = path
        .extension()
        .is_some_and(|found| found == JSON_EXTENSION);
    is_json
        || path
            .file_name()
            .and_then(OsStr::to_str)
            .is_some_and(is_settings)
}

fn watch(root: PathBuf, line: OsString) -> notify::Result<RecommendedWatcher> {
    let mut folders: Vec<PathBuf> = vscode_sources::chain(&root)
        .files
        .iter()
        .filter_map(|file| file.parent().map(Path::to_path_buf))
        .chain([root.clone()])
        .collect();
    folders.sort();
    folders.dedup();
    let (sender, candidates) = mpsc::channel();
    let mut seen = digest(&root);
    // One look at the contents for a burst of events, which ends with the watcher
    thread::spawn(move || {
        while gather(&candidates, SETTLE).is_some() {
            let next = digest(&root);
            let is_changed = next != seen;
            if is_changed {
                seen = next;
                eprintln!("{}", line.to_string_lossy());
            }
        }
    });
    let changed = sender.clone();
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        let is_candidate = event.is_ok_and(|event| {
            !event.kind.is_access() && event.paths.iter().any(|path| may_be_settings(path))
        });
        if is_candidate {
            // The receiver is gone only while the program ends
            let _ = changed.send(());
        }
    })?;
    for folder in folders {
        watcher.watch(&folder, RecursiveMode::NonRecursive)?;
    }
    // A save after the first digest but before its folder was watched has no event of its own
    let _ = sender.send(());
    Ok(watcher)
}

/// Takes the flag this program adds out of `arguments`, and watches as it asks.
pub(crate) fn take(arguments: &mut Vec<OsString>) -> Option<RecommendedWatcher> {
    let line = crate::take_value(arguments, SIGNAL)?;
    let root = PathBuf::from(vscode_sources::value_of(
        arguments,
        vscode_sources::ROOT_FLAG,
    )?);
    watch(root, line)
        .inspect_err(|error| eprintln!("The settings are not watched: {error}"))
        .ok()
}

#[cfg(test)]
mod tests {
    use std::fs;

    use crate::settings::{digest, is_settings};

    #[test]
    fn the_settings_differ_when_a_tsconfig_or_env_file_does() -> std::io::Result<()> {
        assert!(["tsconfig.json", "tsconfig.app.json", ".env", ".env.local"]
            .into_iter()
            .all(is_settings));
        assert!(!["tsconfigs.json", "package.json", ".envrc"]
            .into_iter()
            .any(is_settings));
        let root = tempfile::tempdir()?;
        let first = digest(root.path());
        fs::write(root.path().join("package.json"), "{}")?;
        assert_eq!(digest(root.path()), first);
        fs::write(root.path().join(".env"), "VITE_A=1")?;
        assert_ne!(digest(root.path()), first);
        Ok(())
    }
}
