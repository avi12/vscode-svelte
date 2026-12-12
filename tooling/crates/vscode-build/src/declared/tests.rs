//! What the definitions declare, as the `TypeScript` tests of the entrypoints' declarations had it.

use serde_json::{json, Value};

use crate::declared::{declare, Request};
use crate::manifest::model::Declarations;

fn run(definitions: &[Value]) -> crate::error::Result<Declarations> {
    let request: Request = serde_json::from_value(json!({
        "definitions": definitions,
        "vocabulary": {
            "kinds": {
                "command": "command",
                "settings": "settings",
                "treeDataProvider": "treeDataProvider",
                "webviewViewProvider": "webviewViewProvider",
                "viewContainer": "viewContainer",
                "customEditorProvider": "customEditorProvider",
                "notebookSerializer": "notebookSerializer",
                "typescriptPlugin": "typescriptPlugin",
                "webviewPanelSerializer": "webviewPanelSerializer",
                "uriHandler": "uriHandler",
                "fileSystemProvider": "fileSystemProvider",
                "terminalProfileProvider": "terminalProfileProvider"
            },
            "menus": ["commandPalette", "view/title"],
            "editorPriorities": ["default", "option"],
            "viewVisibilities": ["visible", "collapsed"],
            "viewContainerLocations": ["activitybar", "panel"]
        }
    }))
    .unwrap();
    declare(&request)
}

fn json_of(declared: &Declarations) -> Value {
    serde_json::to_value(declared).unwrap()
}

#[test]
fn views_view_containers_and_menus_are_declared_beside_their_providers_and_commands() {
    let declared = run(&[
        json!({ "kind": "viewContainer", "id": "sample", "title": "Sample", "icon": "$(beaker)", "location": "activitybar" }),
        json!({ "kind": "treeDataProvider", "viewId": "sample.tree", "view": { "name": "Tree", "container": "sample", "when": "true" } }),
        json!({ "kind": "webviewViewProvider", "viewId": "sample.page", "view": { "name": "Page", "container": "explorer" } }),
        json!({ "kind": "treeDataProvider", "viewId": "sample.bare" }),
        json!({
            "kind": "command", "command": "sample.refresh", "title": "Refresh", "icon": "$(refresh)",
            "menus": {
                "commandPalette": { "when": "false" },
                "view/title": [{ "when": "view == sample.tree", "group": "navigation" }, { "group": "more" }]
            }
        }),
    ])
    .unwrap();
    let declared = json_of(&declared);
    assert_eq!(
        declared["viewsContainers"],
        json!({ "activitybar": [{ "id": "sample", "title": "Sample", "icon": "$(beaker)" }] })
    );
    assert_eq!(
        declared["views"],
        json!({
            "sample": [{ "id": "sample.tree", "name": "Tree", "when": "true" }],
            "explorer": [{ "id": "sample.page", "name": "Page", "type": "webview" }]
        })
    );
    assert_eq!(
        declared["commands"],
        json!([{ "command": "sample.refresh", "title": "Refresh", "icon": "$(refresh)" }])
    );
    assert_eq!(
        declared["menus"],
        json!({
            "commandPalette": [{ "command": "sample.refresh", "when": "false" }],
            "view/title": [
                { "command": "sample.refresh", "when": "view == sample.tree", "group": "navigation" },
                { "command": "sample.refresh", "group": "more" }
            ]
        })
    );
}

#[test]
fn a_view_or_a_container_declared_twice_or_an_unknown_menu_stops_the_build() {
    let tree = json!({ "kind": "treeDataProvider", "viewId": "sample.tree", "view": { "name": "Tree", "container": "explorer" } });
    let error = run(&[tree.clone(), tree]).unwrap_err().to_string();
    assert!(error.contains("view sample.tree"), "{error}");
    let panel = json!({ "kind": "viewContainer", "id": "box", "title": "Box", "icon": "$(beaker)", "location": "panel" });
    let mut bar = panel.clone();
    bar["location"] = json!("activitybar");
    let error = run(&[panel, bar]).unwrap_err().to_string();
    assert!(error.contains("view container box"), "{error}");
    let error =
        run(&[json!({ "kind": "command", "command": "sample.go", "menus": { "nowhere": {} } })])
            .unwrap_err()
            .to_string();
    assert!(error.contains("nowhere"), "{error}");
}

#[test]
fn editors_notebooks_and_the_events_vs_code_makes_none_for_come_from_the_entrypoints() {
    let editor =
        json!({ "displayName": "Sample", "selector": [{ "filenamePattern": "*.sample" }] });
    let declared = run(&[
        json!({ "kind": "customEditorProvider", "viewType": "sample.editor", "editor": editor }),
        json!({ "kind": "notebookSerializer", "notebookType": "sample", "notebook": editor }),
        json!({ "kind": "uriHandler" }),
        json!({ "kind": "fileSystemProvider", "scheme": "mem" }),
        json!({ "kind": "uriHandler" }),
    ])
    .unwrap();
    let declared = json_of(&declared);
    assert_eq!(
        declared["customEditors"],
        json!([{ "viewType": "sample.editor", "displayName": "Sample", "selector": [{ "filenamePattern": "*.sample" }] }])
    );
    assert_eq!(
        declared["notebooks"],
        json!([{ "type": "sample", "displayName": "Sample", "selector": [{ "filenamePattern": "*.sample" }] }])
    );
    assert_eq!(
        declared["activationEvents"],
        json!(["onUri", "onFileSystem:mem"])
    );
}

#[test]
fn keybindings_settings_and_plugins_are_read() {
    let declared = run(&[
        json!({ "kind": "command", "command": "a.go", "keybinding": "ctrl+g" }),
        json!({ "kind": "command", "command": "a.stop", "keybinding": { "key": "ctrl+s", "mac": "cmd+s", "when": "x" } }),
        json!({ "kind": "settings", "section": "sample", "shape": { "size": { "type": "number", "default": 3 } } }),
        json!({ "kind": "typescriptPlugin", "name": "p", "languages": ["svelte"] }),
        json!({ "kind": "unknown", "anything": 1 }),
    ])
    .unwrap();
    let declared = json_of(&declared);
    assert_eq!(
        declared["keybindings"],
        json!([
            { "command": "a.go", "key": "ctrl+g" },
            { "command": "a.stop", "key": "ctrl+s", "mac": "cmd+s", "when": "x" }
        ])
    );
    assert_eq!(declared["commands"], json!([]));
    assert_eq!(
        declared["settings"],
        json!({ "sample.size": { "type": "number", "default": 3 } })
    );
    assert_eq!(
        declared["typescriptServerPlugins"],
        json!([{ "name": "p", "languages": ["svelte"] }])
    );
}

#[test]
fn a_mistyped_declaration_stops_the_build() {
    let no_default = run(&[
        json!({ "kind": "settings", "section": "s", "shape": { "n": { "type": "string" } } }),
    ]);
    assert_eq!(
        no_default.unwrap_err().to_string(),
        "The setting s.n needs a default"
    );
    let icon = run(&[json!({ "kind": "command", "command": "a.go", "icon": "$(x)" })]);
    assert!(icon
        .unwrap_err()
        .to_string()
        .contains("icon without a title"));
    assert!(run(&[json!({ "kind": "command", "command": 3 })]).is_err());
    let twice = json!({ "kind": "command", "command": "a.go", "title": "Go" });
    assert!(run(&[twice.clone(), twice])
        .unwrap_err()
        .to_string()
        .contains("command a.go"));
    let priority = json!({ "kind": "customEditorProvider", "viewType": "v", "editor": { "displayName": "D", "selector": [], "priority": "high" } });
    assert!(run(&[priority]).is_err());
}
