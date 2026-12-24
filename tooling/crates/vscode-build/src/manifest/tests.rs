//! What the merge writes, and the contract with what the examples declare:
//! `tooling/contract/manifest/<example>/declared.json` is what an example's entrypoints declare
//! (held there by a TypeScript test), `expected.package.json` what this writes from it.

use std::fs;
use std::path::Path;

use serde_json::{json, Value};

use crate::manifest::merge::with_declarations;
use crate::manifest::model::Declarations;
use crate::manifest::write;

const EXAMPLES: &str = "../../../examples";
const FIXTURES: &str = "../../contract/manifest";
/// Set to rewrite the expected manifests; review the diff before committing.
const UPDATE_VARIABLE: &str = "UPDATE_MANIFEST_GOLDENS";

fn declared(value: Value) -> Declarations {
    serde_json::from_value(value).unwrap()
}

fn merged(source: &Value, declarations: Value) -> Option<Value> {
    let source = source.as_object().unwrap().clone();
    with_declarations(source, &declared(declarations))
        .unwrap()
        .map(Value::Object)
}

fn read(file: &Path) -> Value {
    serde_json::from_str(&fs::read_to_string(file).unwrap()).unwrap()
}

#[test]
fn each_example_gets_its_golden_manifest() {
    let here = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut count = 0;
    for entry in fs::read_dir(here.join(FIXTURES)).unwrap() {
        let fixture = entry.unwrap().path();
        let name = fixture.file_name().unwrap();
        let source = read(&here.join(EXAMPLES).join(name).join("package.json"));
        // `null` for an example that declares nothing, whose manifest is left alone
        let written = merged(&source, read(&fixture.join("declared.json"))).unwrap_or_default();
        let expected = fixture.join("expected.package.json");
        if std::env::var_os(UPDATE_VARIABLE).is_some() {
            let text = serde_json::to_string_pretty(&written).unwrap();
            fs::write(&expected, format!("{text}\n")).unwrap();
        }
        assert_eq!(written, read(&expected), "{}", fixture.display());
        count += 1;
    }
    assert!(count > 0);
}

#[test]
fn declarations_join_the_hand_written_ones_and_leave_with_their_declaration() {
    let source = json!({
        "name": "sample",
        "contributes": { "commands": [{ "command": "sample.hand", "title": "Hand" }] }
    });
    let first = merged(
        &source,
        json!({
            "commands": [{ "command": "sample.greet", "title": "Greet" }],
            "keybindings": [{ "command": "sample.greet", "key": "ctrl+alt+g" }],
            "settings": { "sample.name": { "type": "string", "default": "you" } }
        }),
    )
    .unwrap();
    assert_eq!(
        first["contributes"],
        json!({
            "commands": [
                { "command": "sample.hand", "title": "Hand" },
                { "command": "sample.greet", "title": "Greet" }
            ],
            "keybindings": [{ "command": "sample.greet", "key": "ctrl+alt+g" }],
            "configuration": {
                "title": "sample",
                "properties": { "sample.name": { "type": "string", "default": "you" } }
            }
        })
    );
    let removed = merged(&first, json!({})).unwrap();
    assert_eq!(removed["contributes"], source["contributes"]);
}

#[test]
fn a_block_of_settings_keeps_the_order_of_its_fields() {
    let declarations = json!({ "settings": { "sample.name": { "type": "string" } } });
    let made = merged(
        &json!({ "name": "sample", "displayName": "Sample" }),
        declarations.clone(),
    );
    let again = merged(&made.clone().unwrap(), declarations.clone());
    let text = |manifest: &Value| manifest["contributes"]["configuration"].to_string();
    let unchanged = again.unwrap_or_else(|| made.clone().unwrap());
    assert_eq!(text(&unchanged), text(&made.unwrap()));
    for fields in [
        r#"{"title":"Hand","properties":{"sample.name":{"type":"string"}},"order":1}"#,
        r#"{"properties":{"sample.name":{"type":"string"}},"title":"Hand"}"#,
    ] {
        let block: Value = serde_json::from_str(fields).unwrap();
        let source = json!({ "contributes": { "configuration": block } });
        let written = merged(&source, declarations.clone()).unwrap();
        assert_eq!(text(&written), fields);
    }
}

#[test]
fn a_manifest_nothing_was_declared_for_is_left_alone() {
    assert_eq!(merged(&json!({ "name": "sample" }), json!({})), None);
}

#[test]
fn hand_written_fields_and_other_shortcuts_of_a_declared_command_stay() {
    let source = json!({ "contributes": {
        "commands": [{ "command": "sample.greet", "title": "Old", "icon": "$(add)" }],
        "keybindings": [{ "command": "sample.greet", "key": "f5" }]
    } });
    let first = merged(
        &source,
        json!({
            "commands": [{ "command": "sample.greet", "title": "Greet" }],
            "keybindings": [{ "command": "sample.greet", "key": "ctrl+alt+g" }]
        }),
    )
    .unwrap();
    assert_eq!(
        first["contributes"],
        json!({
            "commands": [{ "command": "sample.greet", "title": "Greet", "icon": "$(add)" }],
            "keybindings": [
                { "command": "sample.greet", "key": "f5" },
                { "command": "sample.greet", "key": "ctrl+alt+g" }
            ]
        })
    );
    let removed = merged(&first, json!({})).unwrap();
    assert_eq!(
        removed["contributes"],
        json!({ "keybindings": [{ "command": "sample.greet", "key": "f5" }] })
    );
}

#[test]
fn custom_editors_notebooks_and_activation_events_leave_with_their_entrypoint() {
    let source = json!({
        "activationEvents": ["workspaceContains:*.sample"],
        "contributes": { "notebooks": [{ "type": "hand", "displayName": "Hand" }] }
    });
    let first = merged(
        &source,
        json!({
            "customEditors": [{ "viewType": "sample.editor" }],
            "notebooks": [{ "type": "sample" }],
            "activationEvents": ["onUri"]
        }),
    )
    .unwrap();
    assert_eq!(
        first["activationEvents"],
        json!(["workspaceContains:*.sample", "onUri"])
    );
    assert_eq!(
        first["contributes"]["customEditors"],
        json!([{ "viewType": "sample.editor" }])
    );
    let removed = merged(&first, json!({})).unwrap();
    assert_eq!(removed["activationEvents"], source["activationEvents"]);
    assert_eq!(removed["contributes"], source["contributes"]);
}

#[test]
fn views_containers_and_menu_entries_join_move_with_their_declaration_and_leave() {
    let source = json!({ "contributes": {
        "views": { "explorer": [{ "id": "sample.hand", "name": "Hand" }] },
        "menus": { "view/title": [{ "command": "sample.hand", "group": "navigation" }] }
    } });
    let container = json!({ "id": "sample", "title": "Sample", "icon": "$(beaker)" });
    let entry = |group: &str| json!({ "command": "sample.refresh", "when": "view == sample.tree", "group": group });
    let first = merged(
        &source,
        json!({
            "commands": [{ "command": "sample.refresh", "title": "Refresh", "icon": "$(refresh)" }],
            "views": { "sample": [{ "id": "sample.tree", "name": "Tree" }] },
            "viewsContainers": { "activitybar": [container] },
            "menus": { "view/title": [entry("navigation")] }
        }),
    )
    .unwrap();
    assert_eq!(
        first["contributes"]["views"],
        json!({
            "explorer": [{ "id": "sample.hand", "name": "Hand" }],
            "sample": [{ "id": "sample.tree", "name": "Tree" }]
        })
    );
    assert_eq!(
        first["contributes"]["viewsContainers"],
        json!({ "activitybar": [container] })
    );
    assert_eq!(
        first["vscodeSvelte"]["menus"],
        json!(["view/title | sample.refresh | view == sample.tree | navigation"])
    );

    // The view moves to the explorer, the entry's group changes and the icon is no longer declared
    let moved = merged(
        &first,
        json!({
            "commands": [{ "command": "sample.refresh", "title": "Refresh" }],
            "views": { "explorer": [{ "id": "sample.tree", "name": "Tree v2" }] },
            "menus": { "view/title": [entry("inline")] }
        }),
    )
    .unwrap();
    assert_eq!(
        moved["contributes"]["views"],
        json!({ "explorer": [
            { "id": "sample.hand", "name": "Hand" },
            { "id": "sample.tree", "name": "Tree v2" }
        ] })
    );
    assert_eq!(moved["contributes"].get("viewsContainers"), None);
    assert_eq!(
        moved["contributes"]["menus"]["view/title"],
        json!([{ "command": "sample.hand", "group": "navigation" }, entry("inline")])
    );
    assert_eq!(
        moved["contributes"]["commands"],
        json!([{ "command": "sample.refresh", "title": "Refresh" }])
    );

    let removed = merged(&moved, json!({})).unwrap();
    assert_eq!(removed["contributes"], source["contributes"]);
}

#[test]
fn the_file_keeps_its_shape_and_two_equal_menu_entries_are_refused() {
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("package.json");
    fs::write(
        &file,
        "{\r\n\t\"name\": \"sample\",\r\n\t\"n\": 1.0\r\n}\r\n",
    )
    .unwrap();
    let declarations = declared(json!({ "activationEvents": ["onUri"] }));
    assert!(write(folder.path(), &declarations).unwrap().is_changed);
    let text = fs::read_to_string(&file).unwrap();
    assert!(text.starts_with("{\r\n\t\"name\": \"sample\",\r\n\t\"n\": 1,\r\n"));
    assert!(!write(folder.path(), &declarations).unwrap().is_changed);
    assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 1);

    let entry = json!({ "command": "sample.greet" });
    let repeated = declared(json!({ "menus": { "view/title": [entry, entry] } }));
    let error = write(folder.path(), &repeated).unwrap_err().to_string();
    assert_eq!(
        error,
        "Two entrypoints declare the menu entry view/title | sample.greet |  | "
    );
}
