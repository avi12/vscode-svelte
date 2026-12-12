use std::path::PathBuf;

use crate::plan::publication::{plan, Destination, Kind, Plan, Request};

fn request(arguments: &[&str], plugins: &[&str]) -> Request {
    Request {
        root: PathBuf::from("/extension"),
        vsce_arguments: arguments
            .iter()
            .map(|argument| (*argument).to_owned())
            .collect(),
        plugins: plugins.iter().map(PathBuf::from).collect(),
    }
}

fn strings(parts: &[&str]) -> Vec<String> {
    parts.iter().map(|part| (*part).to_owned()).collect()
}

#[test]
fn publishing_without_plugins_passes_the_arguments_on_to_vsce() {
    let found = plan(Kind::Publish, &request(&["minor", "--pre-release"], &[]));
    let args = strings(&["publish", "--no-dependencies", "minor", "--pre-release"]);
    assert_eq!(found, Plan::Direct { args });
}

#[test]
fn packaging_without_plugins_is_one_run() {
    let found = plan(Kind::Package, &request(&["--out", "dist"], &[]));
    let args = strings(&["package", "--no-dependencies", "--out", "dist"]);
    assert_eq!(found, Plan::Direct { args });
}

#[test]
fn publishing_with_a_plugin_packages_first_and_publishes_as_made() {
    let found = plan(
        Kind::Publish,
        &request(
            &["--target=win32-x64", "--pre-release", "--skip-duplicate"],
            &["/extension/node_modules/hints/index.js"],
        ),
    );
    let Plan::Publish {
        package_arguments,
        plugin_arguments,
        before,
        after,
    } = found
    else {
        panic!("expected a publish plan");
    };
    assert_eq!(
        package_arguments,
        strings(&[
            "package",
            "--no-dependencies",
            "--target",
            "win32-x64",
            "--pre-release",
            "--out"
        ])
    );
    assert_eq!(
        before,
        strings(&["publish", "--no-dependencies", "--packagePath"])
    );
    assert_eq!(after, strings(&["--pre-release", "--skip-duplicate"]));
    assert_eq!(plugin_arguments.len(), 4);
    assert_eq!(
        plugin_arguments.get(1).map(String::as_str),
        Some("extension/node_modules/hints/index.js")
    );
    assert_eq!(
        plugin_arguments.get(3).map(String::as_str),
        Some("extension/node_modules/hints/package.json")
    );
}

#[test]
fn packaging_with_a_plugin_copies_to_the_folder_or_file_named() {
    let plugins = ["/extension/node_modules/hints/index.js"];
    let to = |arguments: &[&str]| match plan(Kind::Package, &request(arguments, &plugins)) {
        Plan::Package { destination, .. } => Some(destination),
        _ => None,
    };
    let folder = Destination {
        path: PathBuf::from("/extension"),
        is_file: false,
    };
    assert_eq!(to(&[]), Some(folder));
    let named = to(&["-o", "out/x.vsix"]);
    assert_eq!(named.map(|found| found.is_file), Some(true));
    let joined = to(&["--out=dist"]);
    assert_eq!(
        joined.map(|found| found.path),
        Some(PathBuf::from("/extension/dist"))
    );
}

#[test]
fn a_flag_without_a_value_is_dropped() {
    let (rest, value) = crate::plan::publication::take_flag(&strings(&["a", "--out"]), &["--out"]);
    assert_eq!(rest, strings(&["a"]));
    assert_eq!(value, None);
}
