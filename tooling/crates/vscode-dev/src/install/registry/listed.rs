//! VS Code forgets an extension that was uninstalled: it leaves the profile's list and its folder is
//! marked removed, though the folder stays until the next start. An install then refreshes a folder no
//! window reads, so the extension is listed again and its removal mark cleared.

use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{json, Map, Value};

use crate::install::manifest::Identity;
use crate::install::registry::relist::{change, is_of};
use crate::support::error::{Error, Result};

/// The file beside the list that names the folders VS Code has removed.
const OBSOLETE_FILE: &str = ".obsolete";

/// Lists the extension in the `list` when it is not, and clears the removal mark of its `folder`.
/// Returns whether either was needed.
pub(in crate::install) fn ensure_listed(
    list: &Path,
    folder: &Path,
    identity: &Identity,
) -> Result<bool> {
    // With no list, VS Code has not read the folder yet, and will find the extension on its own
    if !list.is_file() {
        return Ok(false);
    }
    let Some(name) = folder.file_name().and_then(|name| name.to_str()) else {
        return Ok(false);
    };
    let id = format!("{}.{}", identity.publisher, identity.name);
    let was_unmarked = clear_mark(folder, name)?;
    let mut is_added = false;
    change(list, |mut entries| {
        is_added = !entries.iter().any(|entry| is_of(entry, &id));
        if is_added {
            entries.push(entry_of(&id, folder, name, &identity.version));
        }
        (entries, Vec::new())
    })?;
    Ok(was_unmarked || is_added)
}

/// What VS Code writes for a side-loaded extension.
fn entry_of(id: &str, folder: &Path, name: &str, version: &str) -> Value {
    let installed_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_millis());
    let path = format!("/{}", folder.to_string_lossy().replace('\\', "/"));
    json!({
        "identifier": { "id": id },
        "version": version,
        "location": { "$mid": 1, "path": path, "scheme": "file" },
        "relativeLocation": name,
        "metadata": {
            "isApplicationScoped": false,
            "isMachineScoped": false,
            "isBuiltin": false,
            "installedTimestamp": installed_at,
            "pinned": true,
            "source": "vsix"
        }
    })
}

/// Removes the folder from the removal marks; whether it was in them.
fn clear_mark(folder: &Path, name: &str) -> Result<bool> {
    let Some(parent) = folder.parent() else {
        return Ok(false);
    };
    let file = parent.join(OBSOLETE_FILE);
    let Ok(text) = fs::read_to_string(&file) else {
        return Ok(false);
    };
    let mut marks: Map<String, Value> =
        serde_json::from_str(&text).map_err(|reason| Error::invalid(&file, reason.to_string()))?;
    let before = marks.len();
    marks.retain(|key, _| !key.eq_ignore_ascii_case(name));
    let is_unchanged = marks.len() == before;
    if is_unchanged {
        return Ok(false);
    }
    let text = serde_json::to_string(&marks).map_err(Error::Encode)?;
    fs::write(&file, text).map_err(Error::on("cannot write", &file))?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use std::fs;

    use serde_json::{json, Value};

    use crate::install::manifest::Identity;
    use crate::install::registry::listed::ensure_listed;

    #[test]
    fn an_uninstalled_extension_is_listed_again_and_no_longer_marked_removed() {
        let root = std::env::temp_dir().join(format!("vscode-dev-listed-{}", std::process::id()));
        let folder = root.join("own.extension-1.0.0");
        fs::create_dir_all(&folder).unwrap();
        let list = root.join("extensions.json");
        let other = json!({ "identifier": { "id": "other.one" } });
        fs::write(&list, json!([other]).to_string()).unwrap();
        fs::write(
            root.join(".obsolete"),
            json!({ "own.extension-1.0.0": true, "kept-2.0.0": true }).to_string(),
        )
        .unwrap();
        let identity = Identity {
            publisher: "Own".into(),
            name: "extension".into(),
            version: "1.0.0".into(),
        };

        assert!(ensure_listed(&list, &folder, &identity).unwrap());

        let after: Value = serde_json::from_str(&fs::read_to_string(&list).unwrap()).unwrap();
        assert_eq!(after[1]["identifier"]["id"], "Own.extension");
        assert_eq!(after[1]["relativeLocation"], "own.extension-1.0.0");
        let marks: Value =
            serde_json::from_str(&fs::read_to_string(root.join(".obsolete")).unwrap()).unwrap();
        assert_eq!(marks, json!({ "kept-2.0.0": true }));
        // Already listed and unmarked: nothing to do
        assert!(!ensure_listed(&list, &folder, &identity).unwrap());
        fs::remove_dir_all(&root).unwrap();
    }
}
