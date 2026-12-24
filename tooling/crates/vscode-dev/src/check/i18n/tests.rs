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

#[test]
fn finds_the_key_of_every_way_to_call() {
    let ways = [
        "i18n.getMessage?.(\"a\")",
        "i18n[\"getMessage\"](\"a\")",
        "i18n['getMessage']?.('a')",
        "i18n?.getMessage (\"a\", [1])",
        "getMessage(/* The title */ \"a\")",
        "getMessage(\n  // The title\n  \"a\"\n)",
    ];
    for way in ways {
        assert_eq!(message_keys(way), ["a"], "{way}");
    }
    let none = [
        "const { getMessage } = i18n;",
        "getMessage",
        "getMessage(// \"a\"",
        "getMessages(\"a\")",
        "map(getMessage)(\"a\")",
    ];
    for text in none {
        assert_eq!(message_keys(text), Vec::<String>::new(), "{text}");
    }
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
    write(&path("utils/word.mts"), "getMessage(\"name\")")?;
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

mod sync_tests {
    use std::fs;

    use crate::check::i18n::sync::{format_message_for_tests, run, to_nls_references_for_tests};

    #[test]
    fn formats_like_chrome_without_substitutions() {
        let format = |message: &str, placeholders: &str| {
            let text = format!(r#"{{ "message": {message:?}, "placeholders": {placeholders} }}"#);
            format_message_for_tests(&text)
        };
        let named = r#"{ "Name": { "content": "hi $1 there" } }"#;
        assert_eq!(format("a $name$ b", named), "a hi  there b");
        assert_eq!(format("$NAME$", named), "hi  there");
        assert_eq!(format("$$ $1 $0 $gone$ $x", "{}"), "$  $0  $x");
        assert_eq!(format("5$", "{}"), "5$");
    }

    #[test]
    fn rewrites_references() {
        assert_eq!(
            to_nls_references_for_tests(r#"{"a":"__MSG_one__ __MSG_@@x__ __MSG___"}"#),
            r#"{"a":"%one% %@@x% __MSG___"}"#
        );
    }

    #[test]
    fn writes_nls_files_and_rewrites_manifest_once() -> Result<(), Box<dyn std::error::Error>> {
        let root = tempfile::tempdir()?;
        let path = |file: &str| root.path().join(file);
        fs::create_dir_all(path("_locales/en"))?;
        fs::create_dir_all(path("_locales/pt-BR"))?;
        fs::write(
            path("package.json"),
            r#"{ "default_locale": "en", "displayName": "__MSG_a__" }"#,
        )?;
        fs::write(
            path("_locales/en/messages.json"),
            r#"{ "a": { "message": "A" }, "b": { "message": "B" } }"#,
        )?;
        fs::write(
            path("_locales/pt-BR/messages.json"),
            r#"{ "a": { "message": "Á" } }"#,
        )?;
        let written = run(root.path())?;
        assert_eq!(written.len(), 3);
        assert_eq!(
            fs::read_to_string(path("package.nls.json"))?,
            "{\n  \"a\": \"A\"\n}\n"
        );
        assert_eq!(
            fs::read_to_string(path("package.nls.pt-BR.json"))?,
            "{\n  \"a\": \"Á\"\n}\n"
        );
        assert!(fs::read_to_string(path("package.json"))?.contains("\"%a%\""));
        assert_eq!(run(root.path())?.len(), 0);
        Ok(())
    }
}
