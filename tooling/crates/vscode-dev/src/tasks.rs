//! The short-lived Node process that does what needs `JavaScript`: `src/commands/tasks/dev-task.ts`
//! reads one request on its standard input and writes its answer to the file the request names.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;

use crate::support::error::{Error, Result};
use crate::support::framework;
use crate::support::schema;

pub(crate) mod answer;
pub(crate) mod bundle;

use answer::Answer;

const TASK_SCRIPT: &str = "src/commands/tasks/dev-task.ts";
/// The command of the CLI that serves the web extension host, which `--web` keeps running.
pub(crate) const WEB_BRIDGE_COMMAND: &str = "web-bridge";
const TASK: &str = "the dev task";

/// One question for the task.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Request<'a> {
    pub(crate) root: &'a Path,
    /// The configuration in use; `None` reads the file as it is now.
    pub(crate) config: Option<&'a Value>,
    /// Whether to write what the entrypoints declare into the manifest.
    pub(crate) is_declarations_wanted: bool,
    pub(crate) is_pages_wanted: bool,
    /// Whether to work out the loader the installed copy is brought up to date with.
    pub(crate) is_loader_wanted: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Sent<'a, Question> {
    #[serde(flatten)]
    request: &'a Question,
    answer_file: &'a Path,
}

fn answer_file() -> PathBuf {
    std::env::temp_dir().join(format!("vscode-dev-{}.json", std::process::id()))
}

/// Runs the task `node` is set to in `root` and reads its answer; what it prints goes straight to
/// this program's output.
fn ask<Question: Serialize, Answered: DeserializeOwned>(
    mut node: Command,
    root: &Path,
    request: &Question,
) -> Result<Answered> {
    let answer_file = answer_file();
    let sent = serde_json::to_vec(&Sent {
        request,
        answer_file: &answer_file,
    })
    .map_err(Error::Encode)?;
    let mut node = node
        .current_dir(root)
        .stdin(Stdio::piped())
        .spawn()
        .map_err(Error::context(framework::CANNOT_START_NODE))?;
    if let Some(mut input) = node.stdin.take() {
        input
            .write_all(&sent)
            .map_err(Error::context("cannot write to the dev task"))?;
    }
    let status = node
        .wait()
        .map_err(Error::context("cannot wait for the dev task"))?;
    if !status.success() {
        return Err(Error::Failed(TASK));
    }
    let answer =
        std::fs::read(&answer_file).map_err(Error::context("no answer of the dev task"))?;
    // Left behind it would only be overwritten by the next task
    let _ = std::fs::remove_file(&answer_file);
    schema::from_json(&answer).map_err(Error::Answer)
}

/// Runs the dev task.
pub(crate) fn run(request: &Request<'_>) -> Result<Answer> {
    run_on(framework::node(), request)
}

fn run_on(mut node: Command, request: &Request<'_>) -> Result<Answer> {
    node.arg(framework::folder().join(TASK_SCRIPT));
    ask(node, request.root, request)
}

/// A file of the contract fixtures, which the `TypeScript` side reads as well.
#[cfg(test)]
pub(crate) fn contract_file(relative: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../contract")
        .join(relative)
}

#[cfg(test)]
mod tests;
