//! The contributions of a manifest, divided into the parts that swap on their own: removing and
//! adding one part leaves what the others contribute as it is.

use std::collections::BTreeMap;

use serde_json::{Map, Value};

use crate::install::manifest::{GATED_CONTRIBUTIONS, OWN_CONTRIBUTIONS};
use crate::support::contributions::ContributionKind;
use crate::support::names::key;

/// One part: its name, and the `contributes` of the companion that holds it.
#[derive(Debug, PartialEq, Eq)]
pub(super) struct Part {
    pub(super) name: String,
    pub(super) contributes: Map<String, Value>,
}

/// What the name of a view container's part begins with. The part holds the container and nothing
/// else, so its id changes only with the container's own identity (id, title, icon, place).
pub(super) const CONTAINER_PART: &str = "viewcontainer-";
/// What the name of the part of a view container held views too begins with: the companions an
/// older version wrote, which VS Code cannot hold beside the ones that replace them.
pub(super) const LEGACY_CONTAINER_PART: &str = "container-";
/// What the name of a view's part begins with, in a contributed container or in VS Code's own.
const VIEW_PART: &str = "view-";
/// The one part that carries the contributions VS Code reads only off an extension whose proposed
/// API it enables. Its companion is written as a built-in one (see `source.rs`), which VS Code
/// enables them for while a window runs, without `--enable-proposed-api`, but drops as a window
/// loads. The installed manifest holds them too (see `GATED_CONTRIBUTIONS`); the loader lists the
/// carrier only where the window did not load them from there.
pub(super) const GATED_PART: &str = "gated";

/// Whether a companion carries the contribution `key`: all but what only the extension can hold.
fn is_carried(key: &str) -> bool {
    !OWN_CONTRIBUTIONS.contains(&key)
}

/// The field that names an entry of a list that is split by entry.
fn entry_name(entry: &Value) -> Option<&str> {
    [key::ENTRY_ID, "viewType", "label", key::PATH]
        .into_iter()
        .find_map(|field| entry.get(field).and_then(Value::as_str))
}

#[derive(Default)]
struct Parts(BTreeMap<String, Map<String, Value>>);

impl Parts {
    fn contributes(&mut self, part: String) -> &mut Map<String, Value> {
        self.0.entry(part).or_default()
    }

    /// Adds `entry` to the list `key` of the part.
    fn push(&mut self, part: String, key: &str, entry: Value) {
        let list = self
            .contributes(part)
            .entry(key)
            .or_insert_with(|| Value::Array(Vec::new()));
        if let Value::Array(list) = list {
            list.push(entry);
        }
    }

    /// One part per entry of a list, or one for the whole of it when it is no list.
    fn by_entry(&mut self, key: &str, value: &Value) {
        let Value::Array(entries) = value else {
            self.contributes(key.to_owned())
                .insert(key.to_owned(), value.clone());
            return;
        };
        for entry in entries {
            let name = entry_name(entry).unwrap_or_default();
            self.push(format!("{key}-{name}"), key, entry.clone());
        }
    }

    /// Each view container on its own: a view comes and goes without the container being swapped.
    fn containers(&mut self, value: &Value) {
        let Some(places) = value.as_object() else {
            return;
        };
        for (place, containers) in places {
            for container in containers.as_array().into_iter().flatten() {
                let name = entry_name(container).unwrap_or_default();
                let part = self.contributes(format!("{CONTAINER_PART}{name}"));
                let places = part
                    .entry(ContributionKind::ViewsContainers.key())
                    .or_insert_with(|| Value::Object(Map::new()));
                if let Value::Object(places) = places {
                    places.insert(place.clone(), Value::Array(vec![container.clone()]));
                }
            }
        }
    }

    /// Each view in a part of its own, so a change of one swaps that one and no other, and the
    /// container it joins is never swapped by it.
    fn views(&mut self, value: &Value) {
        let Some(containers) = value.as_object() else {
            return;
        };
        let key = ContributionKind::Views.key();
        for (container, views) in containers {
            for view in views.as_array().into_iter().flatten() {
                let part = format!("{VIEW_PART}{}", entry_name(view).unwrap_or_default());
                let places = self
                    .contributes(part)
                    .entry(key)
                    .or_insert_with(|| Value::Object(Map::new()));
                if let Value::Object(places) = places {
                    let list = places
                        .entry(container)
                        .or_insert_with(|| Value::Array(Vec::new()));
                    if let Value::Array(list) = list {
                        list.push(view.clone());
                    }
                }
            }
        }
    }
}

/// The parts of `contributes`, by name.
pub(super) fn split(contributes: &Map<String, Value>) -> Vec<Part> {
    let mut parts = Parts::default();
    if let Some(value) = contributes.get(ContributionKind::ViewsContainers.key()) {
        parts.containers(value);
    }
    let held_by_companions = contributes.iter().filter(|(key, _)| is_carried(key));
    for (key, value) in held_by_companions {
        if GATED_CONTRIBUTIONS.contains(&key.as_str()) {
            parts
                .contributes(GATED_PART.to_owned())
                .insert(key.clone(), value.clone());
            continue;
        }
        match ContributionKind::named(key) {
            Some(ContributionKind::ViewsContainers) => {}
            Some(ContributionKind::Views) => parts.views(value),
            Some(kind) if kind.is_split_by_entry() => parts.by_entry(key, value),
            // Menus name submenus, so both swap together
            Some(ContributionKind::Submenus) => {
                let menus = ContributionKind::Menus.key().to_owned();
                parts.contributes(menus).insert(key.clone(), value.clone());
            }
            _ => {
                parts
                    .contributes(key.clone())
                    .insert(key.clone(), value.clone());
            }
        }
    }
    parts
        .0
        .into_iter()
        .map(|(name, contributes)| Part { name, contributes })
        .collect()
}

/// The ids of the views `contributes` holds.
pub(super) fn view_ids(contributes: &Map<String, Value>) -> Vec<String> {
    contributes
        .get(ContributionKind::Views.key())
        .and_then(Value::as_object)
        .into_iter()
        .flat_map(Map::values)
        .filter_map(Value::as_array)
        .flatten()
        .filter_map(|view| view.get(key::ENTRY_ID).and_then(Value::as_str))
        .map(str::to_owned)
        .collect()
}

/// The ids of the view containers `contributes` defines.
pub(super) fn container_ids(contributes: &Map<String, Value>) -> Vec<String> {
    contributes
        .get(ContributionKind::ViewsContainers.key())
        .and_then(Value::as_object)
        .into_iter()
        .flat_map(Map::values)
        .filter_map(Value::as_array)
        .flatten()
        .filter_map(|container| container.get(key::ENTRY_ID).and_then(Value::as_str))
        .map(str::to_owned)
        .collect()
}

/// The ids of the containers the views of `contributes` join.
pub(super) fn view_containers(contributes: &Map<String, Value>) -> Vec<String> {
    contributes
        .get(ContributionKind::Views.key())
        .and_then(Value::as_object)
        .into_iter()
        .flat_map(Map::keys)
        .cloned()
        .collect()
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    use crate::install::companions::split::{split, view_ids, GATED_PART};

    #[test]
    fn the_gated_contributions_share_one_part_and_the_markdown_hook_has_none() {
        let contributes = json!({
            "commands": [{ "command": "a" }],
            "chatSessions": [{ "type": "agent" }],
            "languageModelChatProviders": [{ "vendor": "v" }],
            "markdown.markdownItPlugins": true
        });
        let Value::Object(contributes) = contributes else {
            return;
        };
        let parts = split(&contributes);
        let names: Vec<&str> = parts.iter().map(|part| part.name.as_str()).collect();
        assert_eq!(names, ["commands", GATED_PART]);
        let carrier = parts.iter().find(|part| part.name == GATED_PART);
        let held: Vec<&String> = carrier.map_or_default(|part| part.contributes.keys().collect());
        assert_eq!(held, ["chatSessions", "languageModelChatProviders"]);
    }

    #[test]
    fn a_container_stands_alone_and_each_view_is_a_part_of_its_own() {
        let contributes = json!({
            "commands": [{ "command": "a" }],
            "menus": {},
            "submenus": [],
            "viewsContainers": { "activitybar": [{ "id": "box" }] },
            "views": { "box": [{ "id": "one" }], "explorer": [{ "id": "two" }] },
            "markdown.markdownItPlugins": true,
            "themes": [{ "label": "Night" }, { "label": "Day" }]
        });
        let Value::Object(contributes) = contributes else {
            return;
        };
        let parts = split(&contributes);
        let names: Vec<&str> = parts.iter().map(|part| part.name.as_str()).collect();
        let expected = [
            "commands",
            "menus",
            "themes-Day",
            "themes-Night",
            "view-one",
            "view-two",
            "viewcontainer-box",
        ];
        assert_eq!(names, expected);
        let views: Vec<Vec<String>> = parts
            .iter()
            .map(|part| view_ids(&part.contributes))
            .collect();
        assert_eq!(views.iter().flatten().collect::<Vec<_>>(), ["one", "two"]);
        let container = parts.iter().find(|part| part.name == "viewcontainer-box");
        let held: Vec<&String> = container.map_or_default(|part| part.contributes.keys().collect());
        assert_eq!(held, ["viewsContainers"]);
    }
}
