//! The contract with the TypeScript writer. `tooling/contract/manifest/<example>/` holds what an
//! example's entrypoints declare and the manifest `withDeclarations` writes from it, which is
//! what the TypeScript test pins. The two writers do different jobs: TypeScript merges the
//! declarations into the source manifest at build time; [`sync`] starts from that result and
//! makes the installed one. What they share is the hand-over, so each fixture's TypeScript output
//! (the source manifest when it wrote nothing, `null`) goes through [`sync`] and the result must
//! be that manifest with exactly what installing changes: the contributions only the extension
//! can serve, the loader as `main`, the installed version and identity, the activation events.
//! A change of either writer's side of the hand-over fails here or in the TypeScript test.

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{json, Map, Value};
use tempfile::TempDir;

use crate::install::manifest::{
    sync, Manifest, Written, MARKDOWN_PLUGINS as MARKDOWN_FLAG, OWN_CONTRIBUTIONS,
};
use crate::support::names::key;

const FIXTURES: &str = "../../contract/manifest";
const EXAMPLES: &str = "../../../examples";
const EXPECTED: &str = "expected.package.json";
const LOADER: &str = "./loader.cjs";
const SUFFIX: &str = "-live";
const INSTALLED_VERSION: &str = "9.9.9";
const KEPT_PUBLISHER: &str = "installed-publisher";
const KEPT_NAME: &str = "installed-name";
/// Keys `sync` rewrites; every other key of the TypeScript manifest must come through as it is.
const REWRITTEN: [&str; 7] = [
    key::CONTRIBUTES,
    key::MAIN,
    key::ACTIVATION_EVENTS,
    key::VERSION,
    key::ICON,
    key::PUBLISHER,
    key::NAME,
];

fn crate_path(relative: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join(relative)
}

fn json_file(file: &Path) -> Value {
    let text = fs::read_to_string(file).unwrap_or_else(|_| panic!("cannot read {file:?}"));
    serde_json::from_str(&text).unwrap_or_else(|_| panic!("{file:?} is not JSON"))
}

fn names(entries: Option<&Value>, field: &str) -> Vec<String> {
    entries
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|entry| entry.get(field)?.as_str().map(str::to_owned))
        .collect()
}

/// The manifest TypeScript hands over for `name`.
fn handed_over(name: &str) -> Manifest {
    let written = json_file(&crate_path(FIXTURES).join(name).join(EXPECTED));
    let manifest = if written.is_null() {
        json_file(&crate_path(EXAMPLES).join(name).join("package.json"))
    } else {
        written
    };
    let Value::Object(map) = manifest else {
        panic!("{name}: the manifest is not an object");
    };
    map
}

fn synced(name: &str, is_lazy: bool) -> (Manifest, Manifest) {
    let source = handed_over(name);
    let folder = TempDir::new().expect("temp folder");
    let installed = json!({
        "publisher": KEPT_PUBLISHER,
        "name": KEPT_NAME,
        "version": format!("{INSTALLED_VERSION}{SUFFIX}"),
    });
    fs::write(folder.path().join("package.json"), installed.to_string()).expect("write");
    let root = crate_path(EXAMPLES).join(name);
    let written = Written {
        root: &root,
        main: LOADER,
        is_lazy,
        version_suffix: SUFFIX,
    };
    sync(folder.path(), &source, written).expect("sync");
    let Value::Object(result) = json_file(&folder.path().join("package.json")) else {
        panic!("{name}: the installed manifest is not an object");
    };
    (source, result)
}

fn fixture_names() -> Vec<String> {
    let entries = fs::read_dir(crate_path(FIXTURES)).expect("fixtures");
    entries
        .map(|entry| {
            entry
                .expect("entry")
                .file_name()
                .to_string_lossy()
                .into_owned()
        })
        .collect()
}

#[test]
fn every_fixture_is_installed_as_the_manifest_typescript_wrote_with_only_installing_changed() {
    let all = fixture_names();
    assert_eq!(all.len(), 12);
    for name in all {
        let (source, result) = synced(&name, false);
        for (field, value) in &source {
            if !REWRITTEN.contains(&field.as_str()) {
                assert_eq!(result.get(field), Some(value), "{name}: {field}");
            }
        }
        assert_eq!(result.get(key::MAIN), Some(&json!(LOADER)), "{name}");
        assert_eq!(
            result.get(key::VERSION),
            Some(&json!(INSTALLED_VERSION)),
            "{name}"
        );
        assert_eq!(
            result.get(key::PUBLISHER),
            Some(&json!(KEPT_PUBLISHER)),
            "{name}"
        );
        assert_eq!(result.get(key::NAME), Some(&json!(KEPT_NAME)), "{name}");
        let source_contributes = source.get(key::CONTRIBUTES).and_then(Value::as_object);
        let mut expected = Map::new();
        for own in OWN_CONTRIBUTIONS {
            if let Some(value) = source_contributes.and_then(|found| found.get(own)) {
                expected.insert(own.to_owned(), value.clone());
            }
        }
        expected.insert(MARKDOWN_FLAG.to_owned(), Value::Bool(true));
        assert_eq!(result[key::CONTRIBUTES], Value::Object(expected), "{name}");
    }
}

#[test]
fn what_typescript_contributes_lazily_activates_the_installed_extension() {
    for name in fixture_names() {
        let (source, result) = synced(&name, true);
        let events = result[key::ACTIVATION_EVENTS].as_array().expect("events");
        let contributes = source.get(key::CONTRIBUTES);
        let commands = names(
            contributes.and_then(|found| found.get("commands")),
            "command",
        );
        for command in commands {
            assert!(
                events.contains(&json!(format!("onCommand:{command}"))),
                "{name}: {command}"
            );
        }
        let views = contributes
            .and_then(|found| found.get("views"))
            .and_then(Value::as_object);
        for list in views.into_iter().flat_map(|found| found.values()) {
            for view in names(Some(list), key::ENTRY_ID) {
                assert!(
                    events.contains(&json!(format!("onView:{view}"))),
                    "{name}: {view}"
                );
            }
        }
        let explicit = source.get(key::ACTIVATION_EVENTS).and_then(Value::as_array);
        for event in explicit.into_iter().flatten() {
            assert!(events.contains(event), "{name}: {event}");
        }
    }
}
