use std::fs;

use crate::install::argv::{enable_proposed_api, Argv, Consent};

const VS_CODE_FILE: &str = r#"// This configuration file allows you to pass permanent command line arguments to VS Code.
{
// Enable crash reporting
"enable-crash-reporter": true,

// Unique id used for correlating crash reports
"crash-reporter-id": "abc"
}
"#;

fn run(
    before: Option<&str>,
    ids: &[&str],
    consent: Consent,
) -> Result<(Argv, Option<String>), Box<dyn std::error::Error>> {
    let folder = tempfile::tempdir()?;
    let file = folder.path().join("argv.json");
    if let Some(before) = before {
        fs::write(&file, before)?;
    }
    let ids: Vec<String> = ids.iter().map(|id| (*id).to_owned()).collect();
    let outcome = enable_proposed_api(&file, &ids, consent)?;
    Ok((outcome, fs::read_to_string(&file).ok()))
}

#[test]
fn nothing_is_written_without_consent() -> Result<(), Box<dyn std::error::Error>> {
    let (outcome, after) = run(Some(VS_CODE_FILE), &["me.sample"], Consent::Withheld)?;
    assert_eq!(outcome, Argv::Declined);
    assert_eq!(after.as_deref(), Some(VS_CODE_FILE));
    assert!(outcome.notice().is_none());
    let (_, missing) = run(None, &["me.sample"], Consent::Withheld)?;
    assert!(missing.is_none());
    Ok(())
}

#[test]
fn a_missing_file_is_created() -> Result<(), Box<dyn std::error::Error>> {
    let (outcome, after) = run(None, &["me.a", "me.b"], Consent::Given)?;
    assert_eq!(
        after.as_deref(),
        Some("{\n    \"enable-proposed-api\": [\"me.a\", \"me.b\"]\n}\n")
    );
    assert!(outcome
        .notice()
        .is_some_and(|line| line.contains("restart")));
    Ok(())
}

#[test]
fn the_key_joins_a_commented_file_without_losing_a_comment(
) -> Result<(), Box<dyn std::error::Error>> {
    let (outcome, after) = run(Some(VS_CODE_FILE), &["me.sample"], Consent::Given)?;
    assert_eq!(
        outcome,
        Argv::Written {
            added: vec!["me.sample".to_owned()]
        }
    );
    let after = after.ok_or("no file")?;
    assert!(after.starts_with(&VS_CODE_FILE.replace("\"abc\"\n}", "\"abc\",")));
    assert!(after.ends_with("    \"enable-proposed-api\": [\"me.sample\"]\n}\n"));
    Ok(())
}

#[test]
fn a_trailing_comma_and_an_empty_object_are_both_kept_valid(
) -> Result<(), Box<dyn std::error::Error>> {
    let (_, after) = run(
        Some("{\n  \"a\": 1, // note\n}\n"),
        &["me.x"],
        Consent::Given,
    )?;
    assert_eq!(
        after.as_deref(),
        Some("{\n  \"a\": 1, \n    \"enable-proposed-api\": [\"me.x\"] // note\n}\n")
            .map(|_| "{\n  \"a\": 1,\n    \"enable-proposed-api\": [\"me.x\"] // note\n}\n")
    );
    let (_, after) = run(Some("{}"), &["me.x"], Consent::Given)?;
    assert_eq!(
        after.as_deref(),
        Some("{\n    \"enable-proposed-api\": [\"me.x\"]\n}")
    );
    Ok(())
}

#[test]
fn ids_merge_into_the_list_that_is_there_without_repeating_one(
) -> Result<(), Box<dyn std::error::Error>> {
    let before = "{\n    \"enable-proposed-api\": [\n        \"Me.Sample\", // mine\n        \"other.one\"\n    ],\n    \"x\": 1\n}\n";
    let (outcome, after) = run(
        Some(before),
        &["me.sample", "me.new", "me.new"],
        Consent::Given,
    )?;
    assert_eq!(
        outcome,
        Argv::Written {
            added: vec!["me.new".to_owned()]
        }
    );
    assert_eq!(
        after.as_deref(),
        Some("{\n    \"enable-proposed-api\": [\n        \"Me.Sample\", // mine\n        \"other.one\", \"me.new\"\n    ],\n    \"x\": 1\n}\n")
    );
    let (again, unchanged) = run(after.as_deref(), &["me.new", "ME.SAMPLE"], Consent::Given)?;
    assert_eq!(again, Argv::Unchanged);
    assert_eq!(unchanged, after);
    assert!(again.notice().is_none());
    Ok(())
}

#[test]
fn an_empty_list_and_a_list_with_a_trailing_comma_take_the_id(
) -> Result<(), Box<dyn std::error::Error>> {
    let (_, after) = run(
        Some("{ \"enable-proposed-api\": [] }"),
        &["me.a"],
        Consent::Given,
    )?;
    assert_eq!(
        after.as_deref(),
        Some("{ \"enable-proposed-api\": [\"me.a\"] }")
    );
    let (_, after) = run(
        Some("{ \"enable-proposed-api\": [\"me.b\",] }"),
        &["me.a"],
        Consent::Given,
    )?;
    assert_eq!(
        after.as_deref(),
        Some("{ \"enable-proposed-api\": [\"me.b\", \"me.a\"] }")
    );
    Ok(())
}

#[test]
fn a_file_that_is_no_object_or_has_no_list_is_refused_untouched(
) -> Result<(), Box<dyn std::error::Error>> {
    for bad in [
        "[1]",
        "{ \"enable-proposed-api\": \"me.a\" }",
        "{ \"a\": 1 ",
        "{ /* open }",
    ] {
        let folder = tempfile::tempdir()?;
        let file = folder.path().join("argv.json");
        fs::write(&file, bad)?;
        let outcome = enable_proposed_api(&file, &["me.b".to_owned()], Consent::Given);
        assert!(outcome.is_err(), "{bad}");
        assert_eq!(fs::read_to_string(&file)?, bad);
    }
    Ok(())
}

fn installed_at(folder: &std::path::Path, renamed: Option<&str>) -> crate::install::Installed {
    crate::install::Installed {
        folder: folder.to_path_buf(),
        entry: folder.join("entry.cjs"),
        is_contributions_changed: false,
        is_manifest_changed: false,
        renamed: renamed.map(str::to_owned),
        is_resolution_changed: false,
        notices: Vec::new(),
        loader: crate::install::LoaderChange::Same,
        changed_modules: Vec::new(),
    }
}

#[test]
fn the_flag_lists_the_installed_id_once_and_no_flag_touches_nothing(
) -> Result<(), Box<dyn std::error::Error>> {
    use crate::command::{Mode, Options};

    let base = tempfile::tempdir()?;
    let root = base.path().join("src");
    let installed = base.path().join("vscode/extensions/me.sample-1.0.0");
    fs::create_dir_all(&root)?;
    fs::create_dir_all(&installed)?;
    let manifest = |proposals: &str| {
        format!(
            r#"{{"publisher":"me","name":"sample","version":"1.0.0","enabledApiProposals":{proposals}}}"#
        )
    };
    fs::write(installed.join("package.json"), manifest("[]"))?;
    let argv = base.path().join("vscode/argv.json");
    let options = |consent| Options {
        mode: Mode::Install,
        root: root.clone(),
        extensions_dir: base.path().join("vscode/extensions"),
        entrypoints: None,
        is_web: false,
        consent,
    };
    fs::write(
        root.join("package.json"),
        manifest(r#"["chatSessionsProvider"]"#),
    )?;
    let found = installed_at(&installed, None);
    assert_eq!(super::apply(&options(Consent::Withheld), &found)?, None);
    assert!(!argv.exists());
    assert_eq!(
        super::apply(&options(Consent::Given), &found)?,
        Some(super::RESTART_NOTICE)
    );
    assert!(fs::read_to_string(&argv)?.contains("\"me.sample\""));
    assert_eq!(super::apply(&options(Consent::Given), &found)?, None);
    // A rename lists the successor's id
    let successor = installed_at(&installed, Some("me.successor"));
    assert_eq!(
        super::apply(&options(Consent::Given), &successor)?,
        Some(super::RESTART_NOTICE)
    );
    assert!(fs::read_to_string(&argv)?.contains("\"me.successor\""));
    // Nothing is listed for an extension that declares no proposals
    fs::remove_file(&argv)?;
    fs::write(root.join("package.json"), manifest("[]"))?;
    assert_eq!(super::apply(&options(Consent::Given), &found)?, None);
    assert!(!argv.exists());
    Ok(())
}
