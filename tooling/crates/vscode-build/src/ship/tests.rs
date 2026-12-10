//! What lands in a shipped `node_modules`, and what of it is left alone.

use std::fs;
use std::path::Path;

use serde_json::{json, Value};

use crate::error::{Error, Result};
use crate::ship::{ship, Request, Shipped, SHIPPED_MARKER};

fn package(root: &Path, folder: &str, manifest: &Value, files: &[&str]) {
    let folder = root.join(folder);
    fs::create_dir_all(&folder).unwrap();
    fs::write(folder.join("package.json"), manifest.to_string()).unwrap();
    for file in files {
        let file = folder.join(file);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, "content").unwrap();
    }
}

fn shipped(root: &Path, listed: &[&str], direct: &[&str]) -> Result<Vec<Shipped>> {
    let direct: Vec<Value> = direct
        .iter()
        .map(|name| json!({ "name": name, "folder": root.join("node_modules").join(name) }))
        .collect();
    let request: Request = serde_json::from_value(json!({
        "root": root,
        "listed": listed,
        "folders": [{ "folder": root.join("out"), "direct": direct }]
    }))
    .unwrap();
    ship(&request)
}

#[test]
fn a_dependency_ships_with_its_own_and_a_second_version_goes_inside() {
    let folder = tempfile::tempdir().unwrap();
    let root = &hot_core::canonical(folder.path()).unwrap();
    let native = json!({
        "dependencies": { "shared": "1" },
        "optionalDependencies": { "gone": "1" }
    });
    let nested = "node_modules/native/node_modules/shared";
    package(root, "node_modules/native", &native, &["index.js"]);
    package(root, nested, &json!({}), &["two.js"]);
    package(root, "node_modules/shared", &json!({}), &["one.js"]);

    let found = shipped(root, &["shared"], &["native"]).unwrap();
    let modules = root.join("out").join("node_modules");
    assert_eq!(found[0].names, ["native", "shared"]);
    assert!(!found[0].is_platform_specific);
    assert!(modules.join(SHIPPED_MARKER).exists());
    assert!(modules.join("native/index.js").exists());
    // The listed one is at the top, and the one `native` resolves is inside it
    assert!(modules.join("shared/one.js").exists());
    assert!(modules.join("native/node_modules/shared/two.js").exists());

    // What is stale leaves, and a file that is current is not copied again
    fs::write(modules.join("stale.js"), "").unwrap();
    let kept = modules.join("native/index.js");
    let before = fs::metadata(&kept).unwrap().modified().unwrap();
    shipped(root, &["shared"], &["native"]).unwrap();
    assert!(!modules.join("stale.js").exists());
    assert_eq!(fs::metadata(&kept).unwrap().modified().unwrap(), before);

    assert_eq!(shipped(root, &[], &[]).unwrap(), []);
    assert!(!modules.exists());
}

#[test]
fn an_addon_or_a_declared_platform_marks_the_folder() {
    let folder = tempfile::tempdir().unwrap();
    let root = &hot_core::canonical(folder.path()).unwrap();
    let windows = json!({ "os": ["win32"] });
    package(
        root,
        "node_modules/addon",
        &json!({}),
        &["build/addon.node"],
    );
    package(root, "node_modules/prebuilt", &windows, &[]);
    for name in ["addon", "prebuilt"] {
        assert!(shipped(root, &[], &[name]).unwrap()[0].is_platform_specific);
    }
}

#[test]
fn a_folder_no_build_wrote_and_a_missing_package_stop_the_build() {
    let folder = tempfile::tempdir().unwrap();
    let root = &hot_core::canonical(folder.path()).unwrap();
    let needy = json!({ "dependencies": { "absent": "1" } });
    package(root, "node_modules/needy", &needy, &[]);
    let missing = shipped(root, &[], &["needy"]).unwrap_err().to_string();
    assert!(missing.starts_with("absent, a dependency of "));
    let unlisted = shipped(root, &["absent"], &[]).unwrap_err().to_string();
    assert_eq!(
        unlisted,
        "shippedDependencies names absent, which is not installed"
    );
    package(root, "out/node_modules/mine", &json!({}), &[]);
    let foreign = shipped(root, &[], &["needy"]).unwrap_err();
    assert!(matches!(foreign, Error::ForeignFolder { .. }));
    shipped(root, &[], &[]).unwrap();
    assert!(root.join("out/node_modules/mine").exists());
}
