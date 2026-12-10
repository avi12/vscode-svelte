//! The files a color theme takes in. VS Code watches the theme's own file only, so an edit of one
//! it includes touches the theme's, which has VS Code read the whole theme again.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use serde_json::{Map, Value};
use vscode_sources::{normalize, read_jsonc};
use xxhash_rust::xxh3::Xxh3;

use crate::support::contributions::ThemeContribution;
use crate::support::error::{Error, Result};
use crate::support::names::key;

/// What the included files held at the last look, in the companions' folder.
const SEEN_FILE: &str = "included.json";
/// The keys of a color theme that name another file: a theme to start from, and token colors.
const REFERENCES: [&str; 2] = ["include", "tokenColors"];

/// The files `theme` takes in, directly or through one it takes in.
fn included(theme: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut pending = vec![theme.to_path_buf()];
    while let Some(next) = pending.pop() {
        let document: Value = read_jsonc(&next);
        let folder = next.parent().unwrap_or(theme);
        for name in REFERENCES
            .iter()
            .filter_map(|key| document.get(key)?.as_str())
        {
            let file = normalize(&folder.join(name));
            let is_new = file.is_file() && !found.contains(&file);
            if is_new {
                found.push(file.clone());
                pending.push(file);
            }
        }
    }
    found
}

fn hash(files: &[PathBuf]) -> u64 {
    let mut hasher = Xxh3::new();
    for file in files {
        hasher.update(&fs::read(file).unwrap_or_default());
    }
    hasher.digest()
}

fn touch(file: &Path) -> Result<()> {
    fs::File::options()
        .write(true)
        .open(file)
        .and_then(|found| found.set_modified(SystemTime::now()))
        .map_err(Error::on("cannot touch", file))
}

/// Touches each color theme of `contributes` whose included files differ from the last look.
pub(super) fn touch_changed(
    root: &Path,
    hot: &Path,
    contributes: &Map<String, Value>,
) -> Result<()> {
    let record = hot.join(SEEN_FILE);
    let before: Map<String, Value> = read_jsonc(&record);
    let themes = contributes
        .get(ThemeContribution::Themes.key())
        .and_then(Value::as_array);
    let mut seen = Map::new();
    for path in themes
        .into_iter()
        .flatten()
        .filter_map(|theme| theme.get(key::PATH)?.as_str())
    {
        let theme = normalize(&root.join(path));
        let files = included(&theme);
        if files.is_empty() {
            continue;
        }
        let now = Value::from(hash(&files));
        let is_changed = before.get(path).is_some_and(|then| *then != now);
        if is_changed {
            touch(&theme)?;
        }
        seen.insert(path.to_owned(), now);
    }
    let is_nothing_new = seen.is_empty() || seen == before;
    if is_nothing_new {
        return Ok(());
    }
    fs::create_dir_all(hot).map_err(Error::on("cannot create", hot))?;
    let text = serde_json::to_string(&seen).map_err(Error::Encode)?;
    fs::write(&record, text).map_err(Error::on("cannot write", &record))
}
