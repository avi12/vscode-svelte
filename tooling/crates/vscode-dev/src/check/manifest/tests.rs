use std::fs;

use serde_json::{json, Value};

use crate::check::manifest::problems;

fn messages(manifest: &Value) -> Result<Vec<String>, Box<dyn std::error::Error>> {
    let root = tempfile::tempdir()?;
    fs::create_dir(root.path().join("snippets"))?;
    fs::write(root.path().join("snippets/ts.json"), "{}")?;
    fs::write(root.path().join("package.json"), manifest.to_string())?;
    Ok(problems(root.path())?
        .into_iter()
        .map(|found| format!("{}: {}", found.severity, found.message))
        .collect())
}

#[test]
fn accepts_a_manifest_whose_files_exist() -> Result<(), Box<dyn std::error::Error>> {
    let manifest = json!({ "browser": "./out/web.js", "capabilities": { "virtualWorkspaces": true }, "contributes": {
        "snippets": [{ "path": "./snippets/ts.json" }],
        "walkthroughs": [{ "steps": [{ "media": { "image": "https://example.com/a.png" } }] }]
    } });
    assert_eq!(messages(&manifest)?, Vec::<String>::new());
    Ok(())
}

#[test]
fn names_each_missing_file() -> Result<(), Box<dyn std::error::Error>> {
    let manifest = json!({ "contributes": {
        "grammars": [{ "path": "./grammars/x.json" }],
        "walkthroughs": [{ "steps": [
            { "media": { "image": { "dark": "media/d.svg", "light": "media/l.svg" } } },
            { "media": { "markdown": "m.md" } }
        ] }]
    } });
    let expected = [
        "contributes.grammars names ./grammars/x.json",
        "a walkthrough step's media names media/d.svg",
        "a walkthrough step's media names media/l.svg",
        "a walkthrough step's media names m.md",
    ]
    .map(|start| format!("error: {start}, which does not exist"));
    assert_eq!(messages(&manifest)?, expected);
    Ok(())
}

#[test]
fn checks_the_kinds_proposals_and_capabilities() -> Result<(), Box<dyn std::error::Error>> {
    let manifest = json!({
        "extensionKind": ["workspace", "desktop", "web"],
        "enabledApiProposals": ["editorInsets", "not a name"],
        "capabilities": { "untrustedWorkspaces": { "supported": "limited" } }
    });
    let expected = [
        "error: extensionKind \"desktop\" is none of ui, workspace, web",
        "error: enabledApiProposals \"not a name\" is not a proposal name, optionally with @version",
        "warning: extensionKind lists \"web\", but the manifest has no `browser` entry for the web extension host",
        "warning: enabledApiProposals: the Marketplace refuses to publish such an extension; run it with --enable-proposed-api",
        "error: capabilities.untrustedWorkspaces needs a description when supported is not true",
    ];
    assert_eq!(messages(&manifest)?, expected);
    Ok(())
}

#[test]
fn warns_of_a_browser_entry_without_a_virtual_workspaces_answer(
) -> Result<(), Box<dyn std::error::Error>> {
    let said = json!({ "browser": "dist/web.cjs", "capabilities": { "virtualWorkspaces": true } });
    assert_eq!(messages(&said)?, Vec::<String>::new());
    let unsaid = messages(&json!({ "browser": "dist/web.cjs" }))?;
    assert!(
        matches!(unsaid.as_slice(), [one] if one.starts_with("warning: `browser` is set, but capabilities.virtualWorkspaces is not")),
        "{unsaid:?}"
    );
    assert_eq!(messages(&json!({}))?, Vec::<String>::new());
    Ok(())
}

#[test]
fn reports_a_manifest_of_the_wrong_shape() -> Result<(), Box<dyn std::error::Error>> {
    let found = messages(&json!({ "extensionKind": "ui" }))?;
    let is_field_named = |one: &String| one.starts_with("error: package.json: extensionKind: ");
    assert!(matches!(found.as_slice(), [one] if is_field_named(one)));
    Ok(())
}

#[test]
fn warns_of_a_container_that_lists_no_view_that_is_not_hidden(
) -> Result<(), Box<dyn std::error::Error>> {
    let manifest = json!({ "contributes": {
        "viewsContainers": { "activitybar": [{ "id": "empty" }, { "id": "hidden" }, { "id": "quiet" }, { "id": "full" }] },
        "views": {
            "hidden": [{ "id": "hidden.one", "visibility": "hidden" }],
            "quiet": [{ "id": "quiet.one", "visibility": "collapsed" }],
            "full": [{ "id": "full.one" }]
        }
    } });
    let expected = ["empty", "hidden"].map(|id| {
        format!("warning: contributes.viewsContainers: \"{id}\" lists no view that is not hidden, so VS Code does not show it until a view is; give it one, even collapsed")
    });
    assert_eq!(messages(&manifest)?, expected);
    Ok(())
}

#[test]
fn warns_of_a_proposal_the_api_tables_do_not_know() -> Result<(), Box<dyn std::error::Error>> {
    let manifest = json!({ "enabledApiProposals": ["editorInsets@2", "notAProposal"] });
    let expected = [
        "warning: enabledApiProposals \"notAProposal\" is not a proposal of the API snapshot this vscode-svelte was built from, so its members are not in `vscode-svelte/vscode`",
        "warning: enabledApiProposals: the Marketplace refuses to publish such an extension; run it with --enable-proposed-api",
    ];
    assert_eq!(messages(&manifest)?, expected);
    Ok(())
}
