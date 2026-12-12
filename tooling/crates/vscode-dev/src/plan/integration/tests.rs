use std::fs::{create_dir_all, write};
use std::path::Path;

use tempfile::TempDir;

use crate::plan::integration::{plan, Plan, Request};
use crate::plan::Error;

fn extension() -> TempDir {
    let root = tempfile::tempdir().expect("a folder");
    write(root.path().join("package.json"), "{}").expect("a manifest");
    root
}

fn with_tests(root: &Path) {
    create_dir_all(root.join("test")).expect("a folder");
    write(root.join("test/index.cjs"), "").expect("tests");
}

fn request(root: &Path) -> Request {
    Request {
        root: root.to_path_buf(),
        tests: None,
        version: None,
        workspace: None,
        args: Vec::new(),
        is_web: false,
    }
}

fn install_tool(root: &Path, package: &str, command: &str) {
    let folder = root.join("node_modules").join(package);
    create_dir_all(&folder).expect("a folder");
    let manifest = format!(r#"{{"bin":{{"{command}":"bin/run.js"}}}}"#);
    write(folder.join("package.json"), manifest).expect("a manifest");
}

#[test]
fn a_missing_tests_entry_is_named() {
    let root = extension();
    let found = plan(&request(root.path()));
    assert!(matches!(found, Err(Error::NoTests(_))));
}

#[test]
fn the_workspace_opens_first_and_the_passed_arguments_come_last() {
    let root = extension();
    with_tests(root.path());
    create_dir_all(root.path().join("fixture")).expect("a folder");
    let found = plan(&Request {
        workspace: Some("fixture".into()),
        args: vec!["--locale=en".into()],
        ..request(root.path())
    })
    .expect("a plan");
    let Plan::Desktop {
        launch_before,
        launch_after,
        has_dependencies,
        is_typescript,
        ..
    } = found
    else {
        panic!("expected a desktop plan");
    };
    assert_eq!(launch_before.len(), 1);
    assert!(launch_before
        .first()
        .is_some_and(|path| path.ends_with("fixture")));
    assert_eq!(launch_after, ["--disable-extensions", "--locale=en"]);
    assert!(!has_dependencies);
    assert!(!is_typescript);
}

#[test]
fn the_dependencies_are_installed_and_stay_enabled() {
    let root = extension();
    with_tests(root.path());
    write(
        root.path().join("package.json"),
        r#"{"extensionDependencies":["vscode.git","pub.other"]}"#,
    )
    .expect("a manifest");
    let Ok(Plan::Desktop {
        install_arguments,
        launch_after,
        ..
    }) = plan(&request(root.path()))
    else {
        panic!("expected a desktop plan");
    };
    assert_eq!(install_arguments, ["--install-extension", "pub.other"]);
    assert_eq!(launch_after.len(), 0);
}

#[test]
fn a_typescript_entry_is_compiled_beside_a_folder_of_its_own() {
    let root = extension();
    create_dir_all(root.path().join("test")).expect("a folder");
    write(root.path().join("test/index.ts"), "").expect("tests");
    let Ok(Plan::Desktop {
        is_typescript,
        compiled,
        tests_file,
        ..
    }) = plan(&request(root.path()))
    else {
        panic!("expected a desktop plan");
    };
    assert!(is_typescript);
    assert!(tests_file.ends_with("index.ts"));
    assert!(compiled.file.ends_with("vscode-svelte-tests/index.cjs"));
    assert!(compiled.file.starts_with(&compiled.folder));
}

#[test]
fn a_configuration_runs_in_test_cli_unless_tests_name_a_file() {
    let root = extension();
    with_tests(root.path());
    write(root.path().join(".vscode-test.mjs"), "").expect("a configuration");
    let missing = plan(&request(root.path()));
    assert!(matches!(missing, Err(Error::ToolMissing(_))));
    install_tool(root.path(), "@vscode/test-cli", "vscode-test");
    let Ok(Plan::Configured { script, args }) = plan(&Request {
        version: Some("1.105.0".into()),
        args: vec!["--label".into()],
        ..request(root.path())
    }) else {
        panic!("expected a configured plan");
    };
    assert!(script.ends_with("bin/run.js"));
    assert_eq!(args, ["--code-version", "1.105.0", "--label"]);
    let named = plan(&Request {
        tests: Some("test/index.cjs".into()),
        ..request(root.path())
    });
    assert!(matches!(named, Ok(Plan::Desktop { .. })));
    let workspace = plan(&Request {
        workspace: Some("x".into()),
        ..request(root.path())
    });
    assert!(matches!(workspace, Err(Error::ConfiguredWorkspace)));
}

#[test]
fn web_tests_take_the_dependencies_and_the_folder() {
    let root = extension();
    with_tests(root.path());
    write(
        root.path().join("package.json"),
        r#"{"extensionDependencies":["pub.other"]}"#,
    )
    .expect("a manifest");
    create_dir_all(root.path().join("fixture")).expect("a folder");
    install_tool(root.path(), "@vscode/test-web", "vscode-test-web");
    let Ok(Plan::Web { args, .. }) = plan(&Request {
        is_web: true,
        version: Some("insiders".into()),
        workspace: Some("fixture".into()),
        args: vec!["--browserType=chromium".into()],
        ..request(root.path())
    }) else {
        panic!("expected a web plan");
    };
    assert_eq!(args.first().map(String::as_str), Some("--headless"));
    assert!(args.contains(&"--quality=insiders".to_owned()));
    assert!(args.contains(&"--extensionId=pub.other".to_owned()));
    let position = |wanted: &str| args.iter().position(|argument| argument.contains(wanted));
    assert!(position("--browserType") < position("fixture"));
    assert!(args.last().is_some_and(|last| last.ends_with("fixture")));
}

#[test]
fn a_web_host_refuses_a_workspace_file() {
    let root = extension();
    with_tests(root.path());
    write(root.path().join("a.code-workspace"), "{}").expect("a workspace");
    let found = plan(&Request {
        is_web: true,
        workspace: Some("a.code-workspace".into()),
        ..request(root.path())
    });
    assert!(matches!(found, Err(Error::WebWorkspaceFile)));
}
