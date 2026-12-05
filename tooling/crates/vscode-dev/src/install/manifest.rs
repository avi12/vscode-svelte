//! The installed manifest: the extension folder's, with the installed version and what VS Code
//! added, the loader as its `main`, and no contributions, which its companions hold.

use std::fs;
use std::path::Path;

use serde::Deserialize;
use serde_json::{Map, Value};
use vscode_sources::MANIFEST_FILE;

use crate::support::error::{Error, Result};
use crate::support::schema;

pub(crate) type Manifest = Map<String, Value>;

const CONTRIBUTES: &str = "contributes";
const VERSION: &str = "version";
const MAIN: &str = "main";
/// What names the extension, which stays as installed: a rename takes a reinstall.
const IDENTITY_KEYS: [&str; 2] = ["publisher", "name"];
const ACTIVATION_EVENTS: &str = "activationEvents";
/// Activates the extension in every window: what it contributes is its companions', so VS Code
/// would not know to activate it for them.
const STARTUP: &str = "onStartupFinished";
/// The key of what VS Code adds to an installed manifest.
const METADATA_KEY: &str = "__metadata";
/// What `build` and `dev` record of the contributions they wrote from the entrypoints.
const DECLARED_KEY: &str = "vscodeSvelte";
/// The keys that need no reload: only the package manager reads them, or the running extension
/// takes them from its companions, being active already.
const LIVE_KEYS: [&str; 6] = [
    "dependencies",
    "devDependencies",
    "peerDependencies",
    "scripts",
    ACTIVATION_EVENTS,
    DECLARED_KEY,
];

/// What names the installed folder.
#[derive(Deserialize)]
pub(crate) struct Identity {
    pub(crate) publisher: String,
    pub(crate) name: String,
    pub(crate) version: String,
}

/// What is read of the installed manifest.
#[derive(Deserialize)]
struct Versioned {
    version: String,
}

/// The manifest in `folder`.
pub(crate) fn read(folder: &Path) -> Result<Manifest> {
    schema::read_file(&folder.join(MANIFEST_FILE))
}

/// The typed view `Parsed` of `value`, read from `file`.
fn view<'a, Parsed: Deserialize<'a>, Source>(value: Source, file: &Path) -> Result<Parsed>
where
    Source: serde::Deserializer<'a>,
{
    schema::parse(value).map_err(|reason| Error::invalid(file, reason))
}

impl Identity {
    /// Whether both name one extension, which VS Code tells apart without case.
    pub(crate) fn names_same_extension(&self, other: &Self) -> bool {
        self.publisher.eq_ignore_ascii_case(&other.publisher)
            && self.name.eq_ignore_ascii_case(&other.name)
    }
}

pub(crate) fn identity(manifest: &Manifest, folder: &Path) -> Result<Identity> {
    let value = Value::Object(manifest.clone());
    view(value, &folder.join(MANIFEST_FILE))
}

/// The entries VS Code reads when a window loads.
fn read_by_vs_code(manifest: &Manifest) -> impl Iterator<Item = (&String, &Value)> {
    manifest
        .iter()
        .filter(|(key, _)| !LIVE_KEYS.contains(&key.as_str()))
}

fn is_same_for_vs_code(one: &Manifest, other: &Manifest) -> bool {
    read_by_vs_code(one).count() == read_by_vs_code(other).count()
        && read_by_vs_code(one).all(|(key, value)| other.get(key) == Some(value))
}

/// The source's activation events, with the one that activates it in every window.
fn activation_events(source: &Manifest) -> Value {
    let mut events: Vec<Value> = source
        .get(ACTIVATION_EVENTS)
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let startup = Value::from(STARTUP);
    if !events.contains(&startup) {
        events.push(startup);
    }
    Value::Array(events)
}

/// Writes `source` into the installed copy `folder` where it differs, with `main`, the loader's
/// entry; returns whether what VS Code reads of it changed, which takes a window reload.
pub(super) fn sync(folder: &Path, source: &Manifest, main: &str) -> Result<bool> {
    let file = folder.join(MANIFEST_FILE);
    let installed: Manifest = schema::read_file(&file)?;
    let Versioned { version } = view(Value::Object(installed.clone()), &file)?;
    let mut next = source.clone();
    next.shift_remove(CONTRIBUTES);
    next.insert(MAIN.into(), main.into());
    next.insert(ACTIVATION_EVENTS.into(), activation_events(source));
    next.insert(VERSION.into(), version.into());
    for key in IDENTITY_KEYS {
        if let Some(kept) = installed.get(key) {
            next.insert(key.into(), kept.clone());
        }
    }
    if let Some(metadata) = installed.get(METADATA_KEY) {
        next.insert(METADATA_KEY.into(), metadata.clone());
    }
    if installed != next {
        let mut text = serde_json::to_string_pretty(&next).map_err(Error::Encode)?;
        text.push('\n');
        fs::write(&file, text).map_err(Error::on("cannot write", &file))?;
    }
    Ok(!is_same_for_vs_code(&installed, &next))
}
