//! VS Code reads an extension's activation events as it adds it, and lets one that has not
//! activated be removed and added again while the window runs. So an extension that waits for its
//! events leaves the profile's list for a moment when they change, which no window has to reload
//! for.

use std::fs::{self, OpenOptions};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, SystemTime};

use serde_json::Value;

use crate::support::error::{Error, Result};

/// How long after its last beat a loader is taken to run no more.
const BEAT_LASTS: Duration = Duration::from_secs(10);
/// How long VS Code is left to see the extension gone.
const ABSENCE: Duration = Duration::from_secs(2);
/// The lock the loaders take to change the list, after the list's name.
const LOCK_SUFFIX: &str = ".vscode-svelte-lock";
const STALE_LOCK: Duration = Duration::from_secs(5);
const LOCK_POLL: Duration = Duration::from_millis(25);

/// Whether a window runs the extension's loader, by the file it keeps writing.
pub(in crate::install) fn is_active(beat: &Path) -> bool {
    age_of(beat).is_some_and(|age| age < BEAT_LASTS)
}

/// Removes `id` from the `list` and adds it again, which no window with it active must be asked.
pub(in crate::install) fn relist(list: &Path, id: &str) -> Result<()> {
    // With no list, VS Code has not read the folder yet
    if !list.is_file() {
        return Ok(());
    }
    let removed = change(list, |entries| {
        let (found, rest) = entries.into_iter().partition(|entry| is_of(entry, id));
        (rest, found)
    })?;
    if removed.is_empty() {
        return Ok(());
    }
    thread::sleep(ABSENCE);
    change(list, |mut entries| {
        entries.retain(|entry| !is_of(entry, id));
        entries.extend(removed);
        (entries, Vec::new())
    })?;
    Ok(())
}

pub(super) fn is_of(entry: &Value, id: &str) -> bool {
    entry
        .pointer("/identifier/id")
        .and_then(Value::as_str)
        .is_some_and(|found| found.eq_ignore_ascii_case(id))
}

fn age_of(file: &Path) -> Option<Duration> {
    let changed = fs::metadata(file).ok()?.modified().ok()?;
    SystemTime::now().duration_since(changed).ok()
}

fn lock_of(list: &Path) -> PathBuf {
    let mut name = list.as_os_str().to_owned();
    name.push(LOCK_SUFFIX);
    name.into()
}

/// Rewrites the list whole while no loader changes it; returns what `edit` took out.
pub(super) fn change(
    list: &Path,
    edit: impl FnOnce(Vec<Value>) -> (Vec<Value>, Vec<Value>),
) -> Result<Vec<Value>> {
    let lock = lock_of(list);
    while let Err(error) = OpenOptions::new().write(true).create_new(true).open(&lock) {
        let is_held = error.kind() == std::io::ErrorKind::AlreadyExists;
        if !is_held {
            return Err(Error::on("cannot create", &lock)(error));
        }
        if age_of(&lock).is_some_and(|age| age > STALE_LOCK) {
            fs::remove_file(&lock).map_err(Error::on("cannot remove", &lock))?;
        }
        thread::sleep(LOCK_POLL);
    }
    let written = rewrite(list, edit);
    fs::remove_file(&lock).map_err(Error::on("cannot remove", &lock))?;
    written
}

fn rewrite(
    list: &Path,
    edit: impl FnOnce(Vec<Value>) -> (Vec<Value>, Vec<Value>),
) -> Result<Vec<Value>> {
    let text = fs::read_to_string(list).map_err(Error::on("cannot read", list))?;
    let entries = serde_json::from_str(&text).map_err(Error::Encode)?;
    let (next, taken) = edit(entries);
    let partial = list.with_extension("json.vscode-svelte");
    let text = serde_json::to_string(&next).map_err(Error::Encode)?;
    fs::write(&partial, text).map_err(Error::on("cannot write", &partial))?;
    fs::rename(&partial, list).map_err(Error::on("cannot replace", list))?;
    Ok(taken)
}

#[cfg(test)]
mod tests {
    use std::fs;

    use serde_json::{json, Value};

    use crate::install::registry::relist::{is_active, relist};

    #[test]
    fn the_extension_leaves_the_list_and_comes_back() {
        let folder = std::env::temp_dir().join(format!("vscode-dev-relist-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        let list = folder.join("extensions.json");
        let other = json!({ "identifier": { "id": "other.one" } });
        let own = json!({ "identifier": { "id": "Own.Extension" }, "version": "1.0.0" });
        fs::write(&list, json!([own, other]).to_string()).unwrap();

        relist(&list, "own.extension").unwrap();

        let after: Value = serde_json::from_str(&fs::read_to_string(&list).unwrap()).unwrap();
        assert_eq!(after, json!([other, own]));
        assert!(is_active(&list));
        assert!(!is_active(&folder.join("none")));
        fs::remove_dir_all(&folder).unwrap();
    }
}
