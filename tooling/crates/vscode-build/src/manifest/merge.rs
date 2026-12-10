//! How what the entrypoints declare takes the place of what was written before, beside what is
//! hand-written.

use std::collections::HashSet;

use serde_json::{Map, Value};

use crate::manifest::identity::{self, Field, Identity};
use crate::manifest::model::{
    Block, Configuration, Contributes, Declarations, Entry, Manifest, Placed, Record, RECORD_KEY,
};

const CONTRIBUTES: &str = "contributes";
const PROPERTIES: &str = "properties";

/// The keys of `contributes` that are merged, in the order a manifest that has them lists them,
/// before every other one.
const MERGED_KEYS: [&str; 9] = [
    "commands",
    "keybindings",
    "views",
    "viewsContainers",
    "menus",
    "typescriptServerPlugins",
    "customEditors",
    "notebooks",
    "configuration",
];

/// The manifest with `declared` in place of what was written before; `None` when there is and was
/// nothing. An error says what part of `source` is not shaped as a manifest.
pub(super) fn with_declarations(
    source: Entry,
    declared: &Declarations,
) -> Result<Option<Entry>, String> {
    let manifest: Manifest = serde_path_to_error::deserialize(Value::Object(source.clone()))
        .map_err(|error| error.to_string())?;
    let record = record_of(declared);
    let written = &manifest.written;
    let nothing = Record::default();
    let is_unused = record == nothing && *written == nothing;
    if is_unused {
        return Ok(None);
    }

    // Only a manifest that declares some, or declared some, has the key rewritten
    let is_activation_written =
        !record.activation_events.is_empty() || !written.activation_events.is_empty();
    let merge = Merge {
        written,
        declared,
        title: manifest.display_name.or(manifest.name),
    };
    let contributes = merged_contributions(
        ordered_contributes(source.get(CONTRIBUTES)),
        manifest.contributes.unwrap_or_default(),
        merge,
    );

    let mut next = source;
    if is_activation_written {
        let events = merged_activation_events(
            manifest.activation_events.unwrap_or_default(),
            &written.activation_events,
            &record.activation_events,
        );
        next.insert("activationEvents".to_owned(), events.into());
    }
    next.insert(CONTRIBUTES.to_owned(), Value::Object(contributes));
    let record = serde_json::to_value(record).map_err(|error| error.to_string())?;
    next.insert(RECORD_KEY.to_owned(), record);
    Ok(Some(next))
}

/// What the manifest records as written of `declared`.
fn record_of(declared: &Declarations) -> Record {
    let named = |entries: &[Entry], field: Field| -> Vec<String> {
        entries.iter().map(|entry| field.read(entry)).collect()
    };
    Record {
        commands: named(&declared.commands, Field::Command),
        command_icons: declared
            .commands
            .iter()
            .filter(|entry| entry.contains_key("icon"))
            .map(|entry| Field::Command.read(entry))
            .collect(),
        keybindings: declared
            .keybindings
            .iter()
            .map(identity::keybinding)
            .collect(),
        settings: declared.settings.keys().cloned().collect(),
        views: Identity::View.names(&declared.views),
        views_containers: Identity::View.names(&declared.views_containers),
        menus: Identity::Menu.names(&declared.menus),
        typescript_server_plugins: named(&declared.typescript_server_plugins, Field::Name),
        custom_editors: named(&declared.custom_editors, Field::ViewType),
        notebooks: named(&declared.notebooks, Field::Type),
        activation_events: declared.activation_events.clone(),
    }
}

fn ordered_contributes(current: Option<&Value>) -> Entry {
    let Some(current) = current.and_then(Value::as_object) else {
        return Map::new();
    };
    let merged = MERGED_KEYS
        .iter()
        .filter_map(|key| current.get_key_value(*key));
    let others = current
        .iter()
        .filter(|(key, _)| !MERGED_KEYS.contains(&key.as_str()));
    merged
        .chain(others)
        .map(|(key, value)| (key.clone(), value.clone()))
        .collect()
}

/// What a merge goes by.
struct Merge<'a> {
    written: &'a Record,
    declared: &'a Declarations,
    /// What a configuration block made here is called.
    title: Option<String>,
}

/// `contributes` with the declared lists in place of those written before; a list that ends up
/// empty leaves.
fn merged_contributions(mut contributes: Entry, current: Contributes, merge: Merge<'_>) -> Entry {
    let Merge {
        written,
        declared,
        title,
    } = merge;
    let commands = merged_commands(
        led_by(current.commands, Field::Command),
        written,
        &declared.commands,
    );
    set(&mut contributes, "commands", listed(commands));
    let keybindings = replaced(
        led_by(current.keybindings, Field::Command),
        &written.keybindings,
        &declared.keybindings,
        identity::keybinding,
    );
    set(&mut contributes, "keybindings", listed(keybindings));

    for (key, current, written, declared, identity) in [
        (
            "views",
            current.views,
            &written.views,
            &declared.views,
            Identity::View,
        ),
        (
            "viewsContainers",
            current.views_containers,
            &written.views_containers,
            &declared.views_containers,
            Identity::View,
        ),
        (
            "menus",
            current.menus,
            &written.menus,
            &declared.menus,
            Identity::Menu,
        ),
    ] {
        let merged = merged_placed(current.unwrap_or_default(), written, declared, identity);
        set(&mut contributes, key, merged);
    }

    for (key, current, written, declared, field) in [
        (
            "typescriptServerPlugins",
            current.typescript_server_plugins,
            &written.typescript_server_plugins,
            &declared.typescript_server_plugins,
            Field::Name,
        ),
        (
            "customEditors",
            current.custom_editors,
            &written.custom_editors,
            &declared.custom_editors,
            Field::ViewType,
        ),
        (
            "notebooks",
            current.notebooks,
            &written.notebooks,
            &declared.notebooks,
            Field::Type,
        ),
    ] {
        let merged = replaced(led_by(current, field), written, declared, |entry| {
            field.read(entry)
        });
        set(&mut contributes, key, listed(merged));
    }

    let configuration = merged_configuration(
        current.configuration,
        title,
        &written.settings,
        &declared.settings,
    );
    set(&mut contributes, "configuration", configuration);
    contributes
}

/// Puts `value` under `key`, where the key stood or else last; without one, the key leaves.
fn set(object: &mut Entry, key: &str, value: Option<Value>) {
    match value {
        Some(value) => {
            object.insert(key.to_owned(), value);
        }
        None => {
            object.shift_remove(key);
        }
    }
}

fn listed(entries: Vec<Entry>) -> Option<Value> {
    (!entries.is_empty()).then(|| entries.into_iter().map(Value::Object).collect())
}

/// Each entry with the field that names it first.
fn led_by(entries: Option<Vec<Entry>>, field: Field) -> Vec<Entry> {
    entries
        .unwrap_or_default()
        .into_iter()
        .map(|mut entry| {
            let Some(name) = entry.shift_remove(field.key()) else {
                return entry;
            };
            let mut ordered = Map::new();
            ordered.insert(field.key().to_owned(), name);
            ordered.extend(entry);
            ordered
        })
        .collect()
}

/// The commands with `declared` in place of what was written before. A command keeps its
/// hand-written fields, such as `icon` and `enablement`; one that is no longer declared leaves.
fn merged_commands(current: Vec<Entry>, written: &Record, declared: &[Entry]) -> Vec<Entry> {
    let entries: Vec<Entry> = declared
        .iter()
        .map(|entry| {
            let command = Field::Command.read(entry);
            let mut merged = current
                .iter()
                .find(|previous| Field::Command.read(previous) == command)
                .cloned()
                .unwrap_or_default();
            if written.commands.contains(&command) {
                merged.shift_remove("title");
                merged.shift_remove("category");
            }
            if written.command_icons.contains(&command) {
                merged.shift_remove("icon");
            }
            merged.extend(entry.clone());
            merged
        })
        .collect();
    replaced(current, &written.commands, &entries, |entry| {
        Field::Command.read(entry)
    })
}

/// `current` without what was written before or is declared now, then `declared`.
fn replaced(
    current: Vec<Entry>,
    written: &[String],
    declared: &[Entry],
    name_of: impl Fn(&Entry) -> String,
) -> Vec<Entry> {
    let taken: HashSet<String> = written
        .iter()
        .cloned()
        .chain(declared.iter().map(&name_of))
        .collect();
    current
        .into_iter()
        .filter(|entry| !taken.contains(&name_of(entry)))
        .chain(declared.iter().cloned())
        .collect()
}

/// Each place's entries with `declared` in place of what was written before; `None` when none is
/// left.
fn merged_placed(
    mut current: Placed,
    written: &[String],
    declared: &Placed,
    identity: Identity,
) -> Option<Value> {
    let taken: HashSet<String> = written
        .iter()
        .cloned()
        .chain(identity.names(declared))
        .collect();
    for place in declared.keys() {
        current.entry(place.clone()).or_default();
    }
    let merged: Entry = current
        .into_iter()
        .filter_map(|(place, entries)| {
            let added = declared.get(&place).into_iter().flatten().cloned();
            let all: Vec<Entry> = entries
                .into_iter()
                .filter(|entry| !taken.contains(&identity.read(&place, entry)))
                .chain(added)
                .collect();
            listed(all).map(|all| (place, all))
        })
        .collect();
    (!merged.is_empty()).then_some(Value::Object(merged))
}

/// The activation events with `declared` in place of those written before, after the hand-written
/// ones.
fn merged_activation_events(
    current: Vec<String>,
    written: &[String],
    declared: &[String],
) -> Vec<String> {
    current
        .into_iter()
        .filter(|event| !written.contains(event) && !declared.contains(event))
        .chain(declared.iter().cloned())
        .collect()
}

/// The configuration with `declared` in its first block in place of what was written before; a
/// block without a setting leaves, and a list stays one.
fn merged_configuration(
    current: Option<Configuration>,
    title: Option<String>,
    written: &[String],
    declared: &Entry,
) -> Option<Value> {
    let (mut blocks, was_list) = match current {
        None => (Vec::new(), false),
        Some(Configuration::One(block)) => (vec![block], false),
        Some(Configuration::Many(blocks)) => (blocks, true),
    };
    for block in &mut blocks {
        block
            .properties
            .retain(|name, _| !written.contains(name) && !declared.contains_key(name));
    }
    let is_made = blocks.is_empty();
    if is_made {
        let rest = title
            .into_iter()
            .map(|title| ("title".to_owned(), Value::String(title)))
            .collect();
        blocks.push(Block {
            properties: Map::new(),
            rest,
        });
    }
    if let Some(first) = blocks.first_mut() {
        first.properties.extend(declared.clone());
    }
    let mut all: Vec<Value> = blocks
        .into_iter()
        .filter(|block| !block.properties.is_empty())
        .map(|block| block_value(block, is_made))
        .collect();
    let is_list = was_list || all.len() > 1;
    if is_list {
        Some(Value::Array(all))
    } else {
        all.pop()
    }
}

/// A hand-written block lists its `properties` first, the one made here its `title`.
fn block_value(block: Block, is_made: bool) -> Value {
    let properties = (PROPERTIES.to_owned(), Value::Object(block.properties));
    let value: Map<String, Value> = if is_made {
        block.rest.into_iter().chain([properties]).collect()
    } else {
        [properties].into_iter().chain(block.rest).collect()
    };
    Value::Object(value)
}
