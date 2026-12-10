//! What tells one contributed entry from another, which may be hand-written.

use serde_json::Value;

use crate::manifest::model::{Entry, Placed};

/// What parts of an identity are joined with.
const SEPARATOR: &str = " | ";

/// What a field is read as when the entry has none, as `JavaScript` names it.
const UNDEFINED: &str = "undefined";

/// The field that names an entry of a list.
#[derive(Debug, Clone, Copy)]
pub(super) enum Field {
    Command,
    ViewId,
    Name,
    ViewType,
    Type,
}

impl Field {
    pub(super) const fn key(self) -> &'static str {
        match self {
            Self::Command => "command",
            Self::ViewId => "id",
            Self::Name => "name",
            Self::ViewType => "viewType",
            Self::Type => "type",
        }
    }

    /// The entry's name by this field.
    pub(super) fn read(self, entry: &Entry) -> String {
        entry
            .get(self.key())
            .map_or_else(|| UNDEFINED.to_owned(), as_text)
    }
}

/// How an entry under a place is told from another.
#[derive(Debug, Clone, Copy)]
pub(super) enum Identity {
    /// A view or a view container is its `id`, wherever it goes.
    View,
    /// A menu entry is its place, command, condition and group.
    Menu,
}

impl Identity {
    pub(super) fn read(self, place: &str, entry: &Entry) -> String {
        match self {
            Self::View => Field::ViewId.read(entry),
            Self::Menu => {
                let part = |key| entry.get(key).map_or_default(joined);
                let parts = [part("command"), part("when"), part("group")];
                format!("{place}{SEPARATOR}{}", parts.join(SEPARATOR))
            }
        }
    }

    /// The identities of every entry of every place, as the record names them.
    pub(super) fn names(self, lists: &Placed) -> Vec<String> {
        lists
            .iter()
            .flat_map(|(place, entries)| entries.iter().map(move |entry| self.read(place, entry)))
            .collect()
    }
}

/// What tells one shortcut of a command from another.
pub(super) fn keybinding(entry: &Entry) -> String {
    ["command", "key", "mac", "when"]
        .iter()
        .filter_map(|key| entry.get(*key).map(joined))
        .collect::<Vec<_>>()
        .join(SEPARATOR)
}

/// A value as part of a joined list, where `null` is empty.
fn joined(value: &Value) -> String {
    if value.is_null() {
        String::new()
    } else {
        as_text(value)
    }
}

fn as_text(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        other => other.to_string(),
    }
}
