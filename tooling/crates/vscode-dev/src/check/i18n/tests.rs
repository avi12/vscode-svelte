use std::fs;
use std::path::Path;

use serde_json::json;

use crate::check::i18n::scan::{manifest_references, message_keys};
use crate::check::i18n::{report, Locale};

#[test]
fn finds_keys_as_the_manifest_and_the_sources_name_them() {
    let manifest = json!({ "a": "__MSG_one__ and __MSG_two_2__", "b": ["%three.x%", "100%"] });
    let references = manifest_references([&manifest].into_iter());
    assert_eq!(references, ["one", "two_2", "three.x"]);
    let source = "getMessage(\"a\"); getMessage( 'b', 1); getMessage(key); getMessage(`c${x}`)";
    assert_eq!(message_keys(source), ["a", "b"]);
    assert_eq!(Locale::from("PT-br".to_owned()).to_string(), "pt_BR");
}

fn write(file: &Path, text: &str) -> std::io::Result<()> {
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(file, text)
}

#[test]
fn reports_each_way_catalogs_can_be_wrong() -> Result<(), Box<dyn std::error::Error>> {
    let root = tempfile::tempdir()?;
    let path = |file: &str| root.path().join(file);
    write(
        &path("package.json"),
        r#"{ "default_locale": "en", "displayName": "__MSG_name__", "description": "%gone%" }"#,
    )?;
    write(
        &path("_locales/en/messages.json"),
        r#"{ "name": { "message": "n" }, "b": { "message": "b" },
             "c": { "message": "$x$", "placeholders": { "x": { "content": "$1" } } } }"#,
    )?;
    write(
        &path("_locales/he/messages.json"),
        r#"{ "name": { "message": "n" }, "c": { "message": "c" }, "d": { "message": "d" } }"#,
    )?;
    write(&path("entrypoints/main.ts"), "getMessage(\"c\")")?;
    write(&path("dist/main.js"), "getMessage(\"b\")")?;
    let found: Vec<String> = report(root.path())?
        .problems
        .into_iter()
        .map(|one| format!("{}:{}:{:?}", one.locale, one.key, one.reason))
        .collect();
    let expected = [
        "he:b:Missing",
        "he:c:Placeholders",
        "he:d:Extra",
        "en:gone:UnknownReference",
        "en:b:Unused",
    ];
    assert_eq!(found, expected);
    Ok(())
}
