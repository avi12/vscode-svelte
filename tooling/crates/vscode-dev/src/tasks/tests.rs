//! The contract with `dev-task.ts`: its real answer reads as the types here.

use crate::support::framework;

use super::{run_on, Request};
use crate::tasks::PageImports;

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
            page_imports: PageImports::Served,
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
