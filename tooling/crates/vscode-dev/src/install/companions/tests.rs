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
