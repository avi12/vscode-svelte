use std::path::PathBuf;

use crate::plan::publication::{plan, Destination, Kind, Plan, Publish, Release, Request, Tool};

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
    let found = plan(Kind::Publish, &request(&["minor", "--pre-release"], &[])).unwrap();
    let args = strings(&["publish", "--no-dependencies", "minor", "--pre-release"]);
    assert_eq!(found, Plan::Direct { args });
}

#[test]
fn packaging_without_plugins_is_one_run() {
    let found = plan(Kind::Package, &request(&["--out", "dist"], &[])).unwrap();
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
    )
    .unwrap();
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
    let to = |arguments: &[&str]| match plan(Kind::Package, &request(arguments, &plugins)).unwrap()
    {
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

fn releases(arguments: &[&str]) -> (bool, Vec<Release>) {
    match plan(Kind::Publish, &request(arguments, &[])).unwrap() {
        Plan::Release {
            is_open_vsx_token_needed,
            releases,
        } => (is_open_vsx_token_needed, releases),
        other => panic!("expected a release plan, got {other:?}"),
    }
}

#[test]
fn openvsx_packages_once_then_runs_ovsx_with_the_shared_flags_only() {
    let (needs_token, found) = releases(&["--registry", "openvsx", "--skip-duplicate", "minor"]);
    assert!(needs_token);
    let [one] = found.as_slice() else {
        panic!("one release")
    };
    assert_eq!(one.target, None);
    assert_eq!(
        one.package_arguments,
        strings(&["package", "--no-dependencies", "--out"])
    );
    assert_eq!(
        one.publishes,
        vec![Publish {
            tool: Tool::Ovsx,
            before: strings(&["publish"]),
            after: strings(&["--skip-duplicate"]),
        }]
    );
}

#[test]
fn both_registries_publish_the_marketplace_first_and_pass_no_token() {
    let (_, found) = releases(&["--registry=both", "--pre-release"]);
    let tools: Vec<Tool> = found
        .iter()
        .flat_map(|one| one.publishes.iter().map(|publish| publish.tool))
        .collect();
    assert_eq!(tools, vec![Tool::Vsce, Tool::Ovsx]);
    let text = format!("{found:?}");
    assert!(!text.contains("\"-p\"") && !text.contains("OVSX_PAT"));
}

#[test]
fn each_target_gets_its_own_vsix_in_order_including_web() {
    let (needs_token, found) =
        releases(&["--target", "win32-x64", "linux-x64", "web", "--pre-release"]);
    assert!(!needs_token);
    let targets: Vec<_> = found.iter().map(|one| one.target.clone()).collect();
    assert_eq!(
        targets,
        vec![
            Some("win32-x64".to_owned()),
            Some("linux-x64".to_owned()),
            Some("web".to_owned())
        ]
    );
    let last = found.last().unwrap();
    assert_eq!(
        last.package_arguments,
        strings(&[
            "package",
            "--no-dependencies",
            "--target",
            "web",
            "--pre-release",
            "--out"
        ])
    );
    assert_eq!(last.publishes[0].after, strings(&["--pre-release"]));
}

#[test]
fn one_target_for_the_marketplace_stays_a_direct_run() {
    let found = plan(
        Kind::Publish,
        &request(&["--registry", "marketplace", "--target", "web"], &[]),
    )
    .unwrap();
    let args = strings(&["publish", "--no-dependencies", "--target", "web"]);
    assert_eq!(found, Plan::Direct { args });
}

#[test]
fn an_unknown_registry_is_refused() {
    assert!(plan(Kind::Publish, &request(&["--registry", "npm"], &[])).is_err());
}
