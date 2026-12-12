//! What the entrypoints' default exports declare of the manifest, read as plain data: a mistyped
//! declaration stops the build rather than losing its contribution. Node evaluates the entrypoints
//! and sends their definitions; the kinds and the closed sets of values the declarations use come
//! with them, from their one definition in `TypeScript`.

use indexmap::{IndexMap, IndexSet};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::declared::vocabulary::Vocabulary;
use crate::error::{Error, Result};
use crate::manifest::model::{Declarations, Entry, Placed};

mod command;
mod editor;
mod settings;
#[cfg(test)]
mod tests;
mod view;
mod vocabulary;

/// What `vscode-dev build declare` takes.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Request {
    /// The entrypoints' default exports; a setting's shape is already its JSON schema.
    definitions: Vec<Value>,
    vocabulary: Vocabulary,
}

/// A list of entries, each under the name of where it goes.
type PlacedList = Vec<(String, Entry)>;

/// The definition's kind, when it has one.
fn kind_of(definition: &Value) -> Option<&str> {
    definition.get("kind")?.as_str()
}

/// `definition` as the shape of `kind`.
fn parse<T: DeserializeOwned>(kind: &str, definition: &Value) -> Result<T> {
    serde_path_to_error::deserialize(definition).map_err(|error| Error::Definition {
        kind: kind.to_owned(),
        reason: error.to_string(),
    })
}

/// `value` as an entry.
fn entry_of<T: Serialize>(value: &T) -> Result<Entry> {
    match serde_json::to_value(value).map_err(Error::Encode)? {
        Value::Object(entry) => Ok(entry),
        _ => Ok(Entry::new()),
    }
}

/// Fails when two of `names` are alike.
fn ensure_unique<'a>(what: &'static str, names: impl IntoIterator<Item = &'a str>) -> Result<()> {
    let mut seen = IndexSet::new();
    match names.into_iter().find(|name| !seen.insert(*name)) {
        Some(name) => Err(Error::Repeated {
            what,
            name: name.to_owned(),
        }),
        None => Ok(()),
    }
}

/// The entries by where they go.
fn grouped(placed: PlacedList) -> Placed {
    let mut groups = IndexMap::<String, Vec<Entry>>::new();
    for (place, entry) in placed {
        groups.entry(place).or_default().push(entry);
    }
    groups
}

/// The name an entry of `field` is under.
fn name_in<'a>(entry: &'a Entry, field: &str) -> &'a str {
    entry.get(field).and_then(Value::as_str).unwrap_or_default()
}

/// The declarations among the entrypoints' default exports.
pub(crate) fn declare(request: &Request) -> Result<Declarations> {
    let Request {
        definitions,
        vocabulary,
    } = request;
    let kinds = &vocabulary.kinds;
    let mut commands = Vec::new();
    let mut keybindings = Vec::new();
    let mut menus = PlacedList::new();
    let mut settings = Entry::new();
    let mut views = PlacedList::new();
    let mut containers = PlacedList::new();
    let mut plugins = Vec::new();
    let mut activation_events = IndexSet::new();
    for definition in definitions {
        let Some(kind) = kind_of(definition) else {
            continue;
        };
        let is_command = kind == kinds.command;
        if is_command {
            let declared = command::declare(vocabulary, definition)?;
            commands.extend(declared.command);
            keybindings.extend(declared.keybinding);
            menus.extend(declared.menus);
        }
        settings.extend(settings::declare(vocabulary, definition)?);
        views.extend(view::view(vocabulary, definition)?);
        containers.extend(view::container(vocabulary, definition)?);
        plugins.extend(editor::plugin(vocabulary, definition)?);
        activation_events.extend(editor::activation(vocabulary, definition)?);
    }
    ensure_unique(
        "command",
        commands.iter().map(|entry| name_in(entry, "command")),
    )?;
    ensure_unique("view", views.iter().map(|(_, entry)| name_in(entry, "id")))?;
    ensure_unique(
        "view container",
        containers.iter().map(|(_, entry)| name_in(entry, "id")),
    )?;
    let custom_editors = editor::custom_editors(vocabulary, definitions)?;
    let notebooks = editor::notebooks(vocabulary, definitions)?;
    ensure_unique(
        "custom editor",
        custom_editors
            .iter()
            .map(|entry| name_in(entry, "viewType")),
    )?;
    ensure_unique(
        "notebook type",
        notebooks.iter().map(|entry| name_in(entry, "type")),
    )?;
    Ok(Declarations {
        commands,
        keybindings,
        settings,
        views: grouped(views),
        views_containers: grouped(containers),
        menus: grouped(menus),
        typescript_server_plugins: plugins,
        custom_editors,
        notebooks,
        activation_events: activation_events.into_iter().collect(),
    })
}
