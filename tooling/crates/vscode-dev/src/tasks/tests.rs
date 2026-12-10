//! The contract with `dev-task.ts`: its real answer reads as the types here.

use crate::support::framework;

use crate::support::schema;

use crate::tasks::answer::Answer;
use crate::tasks::bundle::BUNDLE_MODULE;
use crate::tasks::{contract_file, run_on, Request, TASK_SCRIPT, WEB_BRIDGE_COMMAND};

/// An example with host modules and a page, so every part of the answer is filled in.
const EXAMPLE: &str = "examples/counter-view";
/// What names a server's binary: any file stands in, since the task only looks for it.
const BINARY_VARIABLES: [&str; 4] = [
    "VSCODE_SVELTE_DEV",
    "VSCODE_SVELTE_HOT",
    "VSCODE_SVELTE_RELAY",
    "VSCODE_SVELTE_WEB_HOT",
];

#[test]
fn the_dev_tasks_answer_reads_as_these_types() -> Result<(), Box<dyn std::error::Error>> {
    let root = framework::folder().join(EXAMPLE);
    let binary = std::env::temp_dir().join(format!("vscode-dev-contract-{}", std::process::id()));
    std::fs::write(&binary, "")?;
    let mut node = framework::node();
    node.envs(BINARY_VARIABLES.map(|variable| (variable, &binary)));
    let answer = run_on(
        node,
        &Request {
            root: &root,
            config: None,
            is_declarations_wanted: true,
            is_pages_wanted: true,
            is_loader_wanted: true,
        },
    );
    std::fs::remove_file(&binary)?;
    let answer = answer?;
    // An absent field of an optional part reads as `None`, so each is looked for
    assert!(answer.declarations.is_some());
    assert!(answer.pages.and_then(|found| found.command).is_some());
    assert!(answer.loader.is_some());
    assert_ne!(answer.settings.companion_files.refresh_suffix, "");
    Ok(())
}

#[test]
fn each_answer_fixture_reads_as_these_types() -> Result<(), Box<dyn std::error::Error>> {
    for file in ["full", "minimal", "not-asked"] {
        let bytes = std::fs::read(contract_file(&format!("answer/{file}.json")))?;
        let answer: Answer =
            schema::from_json(&bytes).map_err(|error| format!("{file}: {error}"))?;
        let is_full = file == "full";
        assert_eq!(answer.loader.is_some(), is_full, "{file}");
        assert_eq!(answer.declarations.is_some(), file != "not-asked", "{file}");
        assert_eq!(
            answer.pages.and_then(|pages| pages.command).is_some(),
            is_full,
            "{file}"
        );
    }
    Ok(())
}

/// The names both sides need are in one list, which the `TypeScript` side is read against too.
#[test]
fn the_names_both_sides_need_are_the_lists() -> Result<(), Box<dyn std::error::Error>> {
    let text = std::fs::read_to_string(contract_file("names.json"))?;
    let names: std::collections::BTreeMap<String, String> = serde_json::from_str(&text)?;
    let ours = [
        ("devTaskScript", TASK_SCRIPT),
        ("bundleTaskScript", BUNDLE_MODULE),
        ("cliScript", framework::CLI_SCRIPT),
        ("webBridgeCommand", WEB_BRIDGE_COMMAND),
        ("nodeEnv", framework::NODE_ENV),
        ("folderEnv", framework::FOLDER_ENV),
    ];
    assert_eq!(names.len(), ours.len());
    for (key, value) in ours {
        assert_eq!(names.get(key).map(String::as_str), Some(value), "{key}");
    }
    Ok(())
}
