//! The activation events the installed extension declares. By default it activates in every window,
//! since what it contributes is its companions'. With lazy activation it declares the source's
//! events and those VS Code would have made from the contributions.

use serde_json::Value;

use crate::install::manifest::Manifest;
use crate::support::names::key;

/// Activates the extension in every window.
const STARTUP: &str = "onStartupFinished";

/// A contribution VS Code makes an activation event of: its key, the event, and the field of an
/// entry that names it.
const IMPLICIT: [(&str, &str, &str); 8] = [
    ("commands", "onCommand", "command"),
    ("languages", "onLanguage", "id"),
    ("customEditors", "onCustomEditor", "viewType"),
    ("notebooks", "onNotebookSerializer", "type"),
    ("authentication", "onAuthenticationRequest", "id"),
    ("chatParticipants", "onChatParticipant", "id"),
    ("languageModelTools", "onLanguageModelTool", "name"),
    ("walkthroughs", "onWalkthrough", "id"),
];
const VIEWS: &str = "views";
const VIEW_EVENT: &str = "onView";

fn named<'a>(entries: Option<&'a Value>, field: &'a str) -> impl Iterator<Item = &'a str> {
    entries
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(move |entry| entry.get(field).and_then(Value::as_str))
}

fn implicit(source: &Manifest) -> Vec<String> {
    let Some(contributes) = source.get(key::CONTRIBUTES) else {
        return Vec::new();
    };
    let mut events: Vec<String> = IMPLICIT
        .iter()
        .flat_map(|(kind, event, field)| {
            named(contributes.get(kind), field).map(move |name| format!("{event}:{name}"))
        })
        .collect();
    let containers = contributes.get(VIEWS).and_then(Value::as_object);
    events.extend(
        containers
            .into_iter()
            .flat_map(|found| found.values())
            .flat_map(|views| named(Some(views), key::ENTRY_ID))
            .map(|id| format!("{VIEW_EVENT}:{id}")),
    );
    events
}

/// The installed manifest's activation events.
pub(super) fn events(source: &Manifest, is_lazy: bool) -> Value {
    let mut events: Vec<Value> = source
        .get(key::ACTIVATION_EVENTS)
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let added = if is_lazy {
        implicit(source)
    } else {
        vec![STARTUP.to_owned()]
    };
    for event in added.into_iter().map(Value::from) {
        if !events.contains(&event) {
            events.push(event);
        }
    }
    Value::Array(events)
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    use crate::install::manifest::activation::events;
    use crate::install::manifest::Manifest;

    #[test]
    fn lazy_activation_writes_the_events_of_the_contributions() {
        let mut source = Manifest::new();
        source.insert("activationEvents".into(), json!(["onUri"]));
        source.insert(
            "contributes".into(),
            json!({
                "commands": [{ "command": "a.run" }],
                "views": { "explorer": [{ "id": "a.view" }] }
            }),
        );
        let lazy = events(&source, true);
        assert_eq!(lazy, json!(["onUri", "onCommand:a.run", "onView:a.view"]));
        let eager: Value = events(&source, false);
        assert_eq!(eager, json!(["onUri", "onStartupFinished"]));
    }
}
