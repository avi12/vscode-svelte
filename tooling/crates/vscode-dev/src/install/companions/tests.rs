use std::fs;
use std::path::Path;

use serde_json::{json, Value};

use crate::install::companions::sync;
use crate::install::manifest;
use crate::tasks::answer::CompanionFiles;

fn ids(folder: &Path) -> Result<Vec<String>, Box<dyn std::error::Error>> {
    let names = CompanionFiles::sample();
    let plan: Value =
        serde_json::from_slice(&fs::read(folder.join(names.folder).join(names.plan))?)?;
    Ok(plan["extensions"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|companion| companion["id"].as_str().map(str::to_owned))
        .collect())
}

#[test]
fn only_the_part_whose_contribution_or_asset_changed_gets_a_new_companion(
) -> Result<(), Box<dyn std::error::Error>> {
    let root = tempfile::tempdir()?;
    let installed = tempfile::tempdir()?;
    let source = json!({
        "publisher": "me",
        "name": "sample",
        "version": "1.0.0",
        "contributes": {
            "commands": [{ "command": "a", "title": "A" }],
            "snippets": [{ "language": "x", "path": "./snippets.json" }],
            "themes": [{ "label": "Night", "uiTheme": "vs-dark", "path": "./night.json" }]
        }
    });
    fs::write(root.path().join("package.json"), source.to_string())?;
    fs::write(root.path().join("snippets.json"), "1")?;
    fs::write(root.path().join("night.json"), "1")?;
    let source = manifest::read(root.path())?;
    let identity = manifest::identity(&source, root.path())?;
    let names = CompanionFiles::sample();
    let run = || sync(installed.path(), root.path(), &identity, &source, &names);
    assert!(run()?);
    let first = ids(installed.path())?;
    assert_eq!(first.len(), 3);
    assert!(!run()?);
    // VS Code watches a color theme where it is, so its edit changes no companion
    fs::write(root.path().join("night.json"), "2")?;
    assert!(!run()?);
    fs::write(root.path().join("snippets.json"), "2")?;
    assert!(run()?);
    let second = ids(installed.path())?;
    let kept = second.iter().filter(|id| first.contains(id)).count();
    assert_eq!(kept, 2);
    Ok(())
}

#[test]
fn a_link_that_names_the_extension_names_the_companion_that_holds_its_target(
) -> Result<(), Box<dyn std::error::Error>> {
    let root = tempfile::tempdir()?;
    let installed = tempfile::tempdir()?;
    let link = "[Open](command:workbench.action.openWalkthrough?%22me.sample%23intro%22)";
    let step =
        |media: &str| json!({ "id": "s", "title": media, "media": { "markdown": "step.md" } });
    let mut source = json!({
        "publisher": "me",
        "name": "sample",
        "version": "1.0.0",
        "contributes": {
            "viewsWelcome": [{ "view": "v", "contents": "%welcome%" }],
            "walkthroughs": [{ "id": "intro", "steps": [step("one")] }],
            "commands": [{ "command": "a", "title": "A" }]
        }
    });
    fs::write(
        root.path().join("package.nls.json"),
        json!({ "welcome": link }).to_string(),
    )?;
    fs::write(root.path().join("step.md"), link)?;
    let names = CompanionFiles::sample();
    let run = |source: &Value| -> Result<Vec<String>, Box<dyn std::error::Error>> {
        fs::write(root.path().join("package.json"), source.to_string())?;
        let manifest = manifest::read(root.path())?;
        let identity = manifest::identity(&manifest, root.path())?;
        sync(installed.path(), root.path(), &identity, &manifest, &names)?;
        ids(installed.path())
    };
    let first = run(&source)?;
    let held = |ids: &[String], part: &str| -> Option<(String, std::path::PathBuf)> {
        let id = ids
            .iter()
            .find(|id| id.contains(&format!("-hot-{part}-")))?;
        let folder = id.split_once("-hot-")?.1;
        Some((
            id.clone(),
            installed.path().join(&names.folder).join(folder),
        ))
    };
    let (walkthroughs, own_folder) = held(&first, "walkthroughs").ok_or("no walkthroughs")?;
    let (_, welcome) = held(&first, "viewswelcome").ok_or("no welcome")?;
    // The translated welcome and the walkthrough's own page both name the companion
    assert!(fs::read_to_string(welcome.join("package.nls.json"))?.contains(&walkthroughs));
    assert!(fs::read_to_string(own_folder.join("step.md"))?.contains(&walkthroughs));
    assert_eq!(run(&source)?, first);
    source["contributes"]["walkthroughs"][0]["steps"] = json!([step("two")]);
    let second = run(&source)?;
    let (renamed, _) = held(&second, "walkthroughs").ok_or("no walkthroughs")?;
    let (_, welcome) = held(&second, "viewswelcome").ok_or("no welcome")?;
    assert_ne!(renamed, walkthroughs);
    assert!(fs::read_to_string(welcome.join("package.nls.json"))?.contains(&renamed));
    // What links nowhere keeps its companion
    assert_eq!(
        held(&first, "commands").map(|found| found.0),
        held(&second, "commands").map(|found| found.0)
    );
    Ok(())
}

#[test]
fn after_a_rename_a_link_naming_the_new_id_still_names_the_pinned_companion(
) -> Result<(), Box<dyn std::error::Error>> {
    let root = tempfile::tempdir()?;
    let installed = tempfile::tempdir()?;
    let link = "[Open](command:workbench.action.openWalkthrough?%22me.renamed%23intro%22)";
    let source = |name: &str| {
        json!({
            "publisher": "me",
            "name": name,
            "version": "1.0.0",
            "contributes": {
                "viewsWelcome": [{ "view": "v", "contents": "%welcome%" }],
                "walkthroughs": [{ "id": "intro", "steps": [{ "id": "s", "title": "t" }] }]
            }
        })
    };
    fs::write(
        root.path().join("package.nls.json"),
        json!({ "welcome": link }).to_string(),
    )?;
    let names = CompanionFiles::sample();
    for name in ["sample", "renamed"] {
        fs::write(root.path().join("package.json"), source(name).to_string())?;
        let manifest = manifest::read(root.path())?;
        let identity = manifest::identity(&manifest, root.path())?;
        sync(installed.path(), root.path(), &identity, &manifest, &names)?;
    }
    let found = written(installed.path(), &names)?;
    let ids = ids(installed.path())?;
    // Pinned to the first install, so a rename made no companion of its own
    assert!(
        ids.iter().all(|id| id.starts_with("me.sample-hot-")),
        "{ids:?}"
    );
    let walkthroughs = ids
        .iter()
        .find(|id| id.contains("-hot-walkthroughs-"))
        .ok_or("no walkthroughs")?;
    let welcome = found
        .iter()
        .find(|(folder, _)| folder.starts_with("viewswelcome"))
        .ok_or("no welcome")?;
    let text = fs::read_to_string(
        installed
            .path()
            .join(&names.folder)
            .join(&welcome.0)
            .join("package.nls.json"),
    )?;
    assert!(text.contains(walkthroughs.as_str()), "{text}");
    assert!(!text.to_ascii_lowercase().contains("me.renamed"));
    Ok(())
}

#[test]
fn an_edited_command_title_renews_the_menus_too() -> Result<(), Box<dyn std::error::Error>> {
    let root = tempfile::tempdir()?;
    let installed = tempfile::tempdir()?;
    let source = json!({
        "publisher": "me",
        "name": "sample",
        "version": "1.0.0",
        "contributes": {
            "commands": [{ "command": "a", "title": "%title%" }],
            "menus": { "view/title": [{ "command": "a" }] },
            "snippets": []
        }
    });
    fs::write(root.path().join("package.json"), source.to_string())?;
    let source = manifest::read(root.path())?;
    let identity = manifest::identity(&source, root.path())?;
    let names = CompanionFiles::sample();
    let run = |title: &str| -> Result<Vec<String>, Box<dyn std::error::Error>> {
        let messages = json!({ "title": title }).to_string();
        fs::write(root.path().join("package.nls.json"), messages)?;
        sync(installed.path(), root.path(), &identity, &source, &names)?;
        ids(installed.path())
    };
    let first = run("one")?;
    let second = run("two")?;
    // VS Code copies a command into the menu items as it registers them
    let renewed: Vec<_> = second.iter().filter(|id| !first.contains(id)).collect();
    assert_eq!(renewed.len(), 2, "{renewed:?}");
    assert!(renewed.iter().any(|id| id.contains("-hot-menus-")));
    Ok(())
}

/// The manifests of the companions `sync` wrote, by the part their folder is named for.
fn written(
    installed: &Path,
    names: &CompanionFiles,
) -> Result<Vec<(String, Value)>, Box<dyn std::error::Error>> {
    let mut found = Vec::new();
    for entry in fs::read_dir(installed.join(&names.folder))? {
        let path = entry?.path();
        let Ok(text) = fs::read_to_string(path.join("package.json")) else {
            continue;
        };
        let name = path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned());
        found.push((name.unwrap_or_default(), serde_json::from_str(&text)?));
    }
    Ok(found)
}

fn sync_sample(source: &Value) -> Result<Vec<(String, Value)>, Box<dyn std::error::Error>> {
    let root = tempfile::tempdir()?;
    let installed = tempfile::tempdir()?;
    fs::write(root.path().join("package.json"), source.to_string())?;
    let manifest = manifest::read(root.path())?;
    let identity = manifest::identity(&manifest, root.path())?;
    let names = CompanionFiles::sample();
    sync(installed.path(), root.path(), &identity, &manifest, &names)?;
    written(installed.path(), &names)
}

#[test]
fn only_the_carrier_of_an_extension_with_proposals_is_built_in_and_the_rest_keep_their_names(
) -> Result<(), Box<dyn std::error::Error>> {
    let source = json!({
        "publisher": "me",
        "name": "sample",
        "version": "1.0.0",
        "enabledApiProposals": ["chatSessionsProvider"],
        "contributes": {
            "commands": [{ "command": "a", "title": "A" }],
            "chatSessions": [{ "type": "agent" }]
        }
    });
    let companions = sync_sample(&source)?;
    assert_eq!(companions.len(), 2);
    for (folder, manifest) in &companions {
        // Only the carrier ranks as built in: the others keep the names they always had
        let is_carrier = folder.starts_with("gated-");
        assert_eq!(manifest.get("isBuiltin").is_some(), is_carrier, "{folder}");
        // The proposals are the carrier's to hold: VS Code enables them for no other companion
        assert_eq!(
            manifest.get("enabledApiProposals").is_some(),
            is_carrier,
            "{folder}"
        );
    }
    // The gated contribution travels in one companion of its own, off the others'
    let carrier: Vec<_> = companions
        .iter()
        .filter(|(_, manifest)| manifest["contributes"].get("chatSessions").is_some())
        .collect();
    assert_eq!(carrier.len(), 1);
    assert!(carrier[0].0.starts_with("gated-"));
    Ok(())
}

#[test]
fn nothing_is_built_in_without_proposals() -> Result<(), Box<dyn std::error::Error>> {
    for proposals in [None, Some(json!([]))] {
        let mut source = json!({
            "publisher": "me",
            "name": "sample",
            "version": "1.0.0",
            "contributes": { "commands": [{ "command": "a", "title": "A" }] }
        });
        if let Some(proposals) = proposals {
            source["enabledApiProposals"] = proposals;
        }
        let companions = sync_sample(&source)?;
        assert_eq!(companions.len(), 1);
        assert!(companions
            .iter()
            .all(|(_, manifest)| manifest.get("isBuiltin").is_none()));
    }
    Ok(())
}

#[test]
fn the_plan_marks_the_carrier_so_the_loader_can_tell_it_from_the_rest(
) -> Result<(), Box<dyn std::error::Error>> {
    let root = tempfile::tempdir()?;
    let installed = tempfile::tempdir()?;
    let source = json!({
        "publisher": "me",
        "name": "sample",
        "version": "1.0.0",
        "enabledApiProposals": ["chatSessionsProvider"],
        "contributes": {
            "commands": [{ "command": "a", "title": "A" }],
            "chatSessions": [{ "type": "agent" }]
        }
    });
    fs::write(root.path().join("package.json"), source.to_string())?;
    let manifest = manifest::read(root.path())?;
    let identity = manifest::identity(&manifest, root.path())?;
    let names = CompanionFiles::sample();
    sync(installed.path(), root.path(), &identity, &manifest, &names)?;
    let plan_file = installed.path().join(&names.folder).join(&names.plan);
    let plan: Value = serde_json::from_str(&fs::read_to_string(plan_file)?)?;
    let marked: Vec<(bool, bool)> = plan["extensions"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|companion| {
            let id = companion["id"].as_str().unwrap_or_default();
            (
                id.contains("-gated-"),
                companion["isBuiltin"] == json!(true),
            )
        })
        .collect();
    assert_eq!(marked.len(), 2);
    assert!(marked
        .iter()
        .all(|(is_carrier, is_builtin)| is_carrier == is_builtin));
    Ok(())
}
