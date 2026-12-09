//! What an edit leaves of the companions that hold a view container: its identity alone names it.

use std::fs;

use serde_json::{json, Value};

use crate::install::companions::sync;
use crate::install::manifest;
use crate::tasks::answer::CompanionFiles;

/// A source folder and the folder it is installed to.
struct Stable {
    root: tempfile::TempDir,
    installed: tempfile::TempDir,
}

impl Stable {
    fn new() -> Result<Self, Box<dyn std::error::Error>> {
        Ok(Self {
            root: tempfile::tempdir()?,
            installed: tempfile::tempdir()?,
        })
    }

    fn plan(&self, source: &Value) -> Result<Value, Box<dyn std::error::Error>> {
        fs::write(self.root.path().join("package.json"), source.to_string())?;
        let manifest = manifest::read(self.root.path())?;
        let identity = manifest::identity(&manifest, self.root.path())?;
        let names = CompanionFiles::sample();
        sync(
            self.installed.path(),
            self.root.path(),
            &identity,
            &manifest,
            &names,
        )?;
        let file = self.installed.path().join(&names.folder).join(&names.plan);
        Ok(serde_json::from_str(&fs::read_to_string(file)?)?)
    }

    /// The id of the companion whose name has `part` after the mark.
    fn id_of(plan: &Value, part: &str) -> Option<String> {
        let mark = format!("-hot-{part}-");
        plan["extensions"]
            .as_array()?
            .iter()
            .filter_map(|companion| companion["id"].as_str())
            .find(|id| id.contains(&mark))
            .map(str::to_owned)
    }
}

fn panel(title: &str, view: &str, proposals: &[&str]) -> Value {
    json!({
        "publisher": "me",
        "name": "sample",
        "version": "1.0.0",
        "enabledApiProposals": proposals,
        "contributes": {
            "commands": [{ "command": "a", "title": "A" }],
            "viewsContainers": { "activitybar": [{ "id": "box", "title": title, "icon": "x.svg" }] },
            "views": { "box": [{ "id": "one", "name": view }, { "id": "two", "name": "Two" }] },
            "viewsWelcome": [{ "view": "one", "contents": "Hi" }]
        }
    })
}

#[test]
fn an_edit_that_is_not_of_the_container_leaves_the_container_companion_as_it_is(
) -> Result<(), Box<dyn std::error::Error>> {
    let stable = Stable::new()?;
    fs::write(stable.root.path().join("x.svg"), "1")?;
    let first = stable.plan(&panel("Box", "One", &[]))?;
    let container = Stable::id_of(&first, "viewcontainer-box");
    assert!(container.is_some());
    // A view's name, a view's addition, the welcome text, the proposals: none renames the container
    let mut source = panel("Box", "One renamed", &["chatSessionsProvider"]);
    let views = source["contributes"]["views"]["box"].as_array_mut();
    if let Some(views) = views {
        views.push(json!({ "id": "three", "name": "Three" }));
    }
    source["contributes"]["viewsWelcome"][0]["contents"] = "Hello".into();
    let second = stable.plan(&source)?;
    assert_eq!(Stable::id_of(&second, "viewcontainer-box"), container);
    // Only the view that was edited is another companion
    assert_ne!(
        Stable::id_of(&second, "view-one"),
        Stable::id_of(&first, "view-one")
    );
    assert_eq!(
        Stable::id_of(&second, "view-two"),
        Stable::id_of(&first, "view-two")
    );
    assert!(Stable::id_of(&second, "view-three").is_some());
    // The container's own identity does rename it
    let third = stable.plan(&panel("Renamed", "One", &[]))?;
    assert_ne!(Stable::id_of(&third, "viewcontainer-box"), container);
    assert_eq!(
        Stable::id_of(&third, "view-two"),
        Stable::id_of(&first, "view-two")
    );
    Ok(())
}

#[test]
fn the_plan_names_the_views_and_containers_a_companion_holds_and_a_keepalive_per_container(
) -> Result<(), Box<dyn std::error::Error>> {
    let stable = Stable::new()?;
    fs::write(stable.root.path().join("x.svg"), "1")?;
    let plan = stable.plan(&panel("Box", "One", &[]))?;
    let find = |part: &str| {
        plan["extensions"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|companion| companion["id"].as_str().is_some_and(|id| id.contains(part)))
            .cloned()
            .unwrap_or_default()
    };
    assert_eq!(
        find("-hot-viewcontainer-box-")["containers"],
        json!(["box"])
    );
    assert_eq!(find("-hot-viewcontainer-box-")["views"], json!([]));
    assert_eq!(find("-hot-view-one-")["viewContainers"], json!(["box"]));
    assert_eq!(find("-hot-view-one-")["views"], json!(["one"]));
    let keepalive = &plan["keepalives"]["box"];
    assert!(keepalive["id"]
        .as_str()
        .is_some_and(|id| id.contains("-hot-keepalive-box-")));
    assert_eq!(keepalive["views"], json!(["vscodeSvelte.keepAlive.box"]));
    // Not among the companions wanted: the loader adds it for the swap alone
    assert!(Stable::id_of(&plan, "keepalive-box").is_none());
    assert_eq!(plan["legacy"], json!(["me.sample-hot-container-"]));
    Ok(())
}

#[test]
fn a_companion_that_gates_nothing_holds_no_proposals_and_keeps_its_name_when_they_change(
) -> Result<(), Box<dyn std::error::Error>> {
    let stable = Stable::new()?;
    fs::write(stable.root.path().join("x.svg"), "1")?;
    let first = stable.plan(&panel("Box", "One", &["chatSessionsProvider"]))?;
    let second = stable.plan(&panel("Box", "One", &["chatSessionsProvider", "other"]))?;
    assert_eq!(first["extensions"], second["extensions"]);
    Ok(())
}
