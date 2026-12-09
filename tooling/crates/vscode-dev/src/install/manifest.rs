//! The installed manifest: the extension folder's, with the installed version and what VS Code
//! added, the loader as its `main`, and no contributions but those only the extension itself can
//! serve: its companions hold the others.

use std::fs;
use std::path::Path;

use serde::Deserialize;
use serde_json::{Map, Value};
use vscode_sources::MANIFEST_FILE;
use xxhash_rust::xxh3::xxh3_64;

use crate::install::files::write_if_different;
use crate::support::error::{Error, Result};
use crate::support::names::key;
use crate::support::schema;

mod activation;
mod changes;
pub(super) mod contributed;
pub(super) mod translations;

pub(crate) use changes::Changes;

pub(crate) type Manifest = Map<String, Value>;

/// What names the extension, which stays as installed: a rename takes a reinstall.
const IDENTITY_KEYS: [&str; 2] = [key::PUBLISHER, key::NAME];
/// The contributions a companion cannot hold, which the installed manifest keeps itself. Markdown
/// calls `extendMarkdownIt` of whoever contributes it, which a companion, having no code, cannot
/// answer.
pub(super) const OWN_CONTRIBUTIONS: [&str; 1] = [MARKDOWN_PLUGINS];
/// The contributions VS Code reads only off an extension whose proposed API it enables, which a
/// window does for the ids `argv.json` lists, at its start. The installed manifest holds them, so a
/// window started with the extension listed registers them as it loads; the built-in carrier
/// companion (see `companions/split.rs`) holds them too, for a window started without. Which of
/// the two registers is the running loader's to decide (see `reconcile.cjs`): it lists the carrier
/// only where the window did not load them from the manifest, so a type is never registered twice.
pub(super) const GATED_CONTRIBUTIONS: [&str; 2] = ["chatSessions", "languageModelChatProviders"];
/// The own contribution the installed manifest always holds, so adding or removing it takes no
/// reload: the runtime keeps the parser as it is while the sources do not contribute it.
const MARKDOWN_PLUGINS: &str = "markdown.markdownItPlugins";
/// What the icon copied under a name of its content begins with.
const ICON_PREFIX: &str = "vscode-svelte-icon-";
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

/// The contributions the installed manifest holds itself.
fn own_contributions(source: &Manifest) -> Manifest {
    let contributes = source.get(key::CONTRIBUTES).and_then(Value::as_object);
    let mut own: Manifest = OWN_CONTRIBUTIONS
        .into_iter()
        .chain(GATED_CONTRIBUTIONS)
        .filter_map(|name| Some((name.to_owned(), contributes?.get(name)?.clone())))
        .collect();
    own.insert(MARKDOWN_PLUGINS.into(), Value::Bool(true));
    own
}

/// Copies the icon under a name of its content, since VS Code keeps a picture by its address, and
/// returns that name.
fn dated_icon(folder: &Path, root: &Path, source: &Manifest) -> Result<Option<String>> {
    let Some(icon) = source.get(key::ICON).and_then(Value::as_str) else {
        return Ok(None);
    };
    let Ok(bytes) = fs::read(root.join(icon)) else {
        return Ok(None);
    };
    let extension = Path::new(icon)
        .extension()
        .and_then(|found| found.to_str())
        .unwrap_or_default();
    let name = format!("{ICON_PREFIX}{:016x}.{extension}", xxh3_64(&bytes));
    write_if_different(&folder.join(&name), &bytes)?;
    Ok(Some(name))
}

/// Whether `folder` is among a VS Code server's extensions, such as `~/.vscode-server/extensions`.
fn is_on_server(folder: &Path) -> bool {
    folder.components().any(|part| {
        part.as_os_str()
            .to_string_lossy()
            .starts_with(".vscode-server")
    })
}

/// What [`sync`] writes besides the source.
#[derive(Debug, Clone, Copy)]
pub(super) struct Written<'a> {
    /// The extension folder.
    pub(super) root: &'a Path,
    /// The loader's entry.
    pub(super) main: &'a str,
    /// Whether activation is left to the events.
    pub(super) is_lazy: bool,
    /// What the loader appends to the version for a moment to refresh the Extensions view, which
    /// is never the version to keep.
    pub(super) version_suffix: &'a str,
}

/// Writes `source` into the installed copy `folder` where it differs; returns what the difference
/// comes to.
pub(super) fn sync(folder: &Path, source: &Manifest, written: Written<'_>) -> Result<Changes> {
    let file = folder.join(MANIFEST_FILE);
    let installed: Manifest = schema::read_file(&file)?;
    let Versioned { version } = view(Value::Object(installed.clone()), &file)?;
    let version = version
        .strip_suffix(written.version_suffix)
        .map_or(version.clone(), str::to_owned);
    let mut next = source.clone();
    next.shift_remove(key::CONTRIBUTES);
    next.insert(
        key::CONTRIBUTES.into(),
        Value::Object(own_contributions(source)),
    );
    if let Some(icon) = dated_icon(folder, written.root, source)? {
        next.insert(key::ICON.into(), icon.into());
    }
    next.insert(key::MAIN.into(), written.main.into());
    next.insert(
        key::ACTIVATION_EVENTS.into(),
        activation::events(source, written.is_lazy),
    );
    next.insert(key::VERSION.into(), version.into());
    for key in IDENTITY_KEYS {
        if let Some(kept) = installed.get(key) {
            next.insert(key.into(), kept.clone());
        }
    }
    if let Some(metadata) = installed.get(key::METADATA) {
        next.insert(key::METADATA.into(), metadata.clone());
    }
    let is_changed = installed != next;
    if is_changed {
        let mut text = serde_json::to_string_pretty(&next).map_err(Error::Encode)?;
        text.push('\n');
        fs::write(&file, text).map_err(Error::on("cannot write", &file))?;
    }
    let window = changes::Window {
        is_lazy: written.is_lazy,
        is_remote: is_on_server(folder),
    };
    Ok(changes::compare(&installed, &next, window))
}

#[cfg(test)]
mod goldens;
