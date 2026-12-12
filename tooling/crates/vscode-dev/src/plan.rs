//! What `vscode-svelte package`, `publish` and `test` decide before they hand over to `vsce` or the
//! test runners: `vscode-dev plan <package|publish|test>` reads a request as JSON on its standard
//! input and prints the plan as JSON. Node only runs what the plan says.

use std::ffi::OsString;
use std::io::Read;
use std::path::PathBuf;
use std::process::ExitCode;

use serde::de::DeserializeOwned;
use serde::Serialize;

mod integration;
mod publication;

const COMMAND: &str = "plan";
const PACKAGE: &str = "package";
const PUBLISH: &str = "publish";
const TEST: &str = "test";

/// What stops a plan.
#[derive(Debug, thiserror::Error)]
pub(crate) enum Error {
    #[error(
        "Usage: vscode-dev plan <package|publish|test>, with its request as JSON on standard input"
    )]
    Usage,
    #[error(transparent)]
    Registry(#[from] publication::UnknownRegistry),
    #[error("cannot read the request: {0}")]
    Input(std::io::Error),
    #[error("unreadable request: {0}")]
    Request(serde_json::Error),
    #[error("cannot write the plan: {0}")]
    Encode(serde_json::Error),
    #[error("No package.json in {}; run it in the extension folder", .0.display())]
    NoManifest(PathBuf),
    #[error("{}: {reason}", file.display())]
    Manifest { file: PathBuf, reason: String },
    #[error("No tests at {}; add a module that exports run(), or name one with --tests", .0.display())]
    NoTests(PathBuf),
    #[error("No workspace at {}", .0.display())]
    NoWorkspace(PathBuf),
    #[error("Name the workspace as `workspaceFolder` in .vscode-test, or run a --tests file")]
    ConfiguredWorkspace,
    #[error("A web extension host opens a workspace folder, not a .code-workspace file")]
    WebWorkspaceFile,
    #[error("{0} is not installed: bun add --dev {0}")]
    ToolMissing(&'static str),
    #[error("{} is unreadable: {reason}", file.display())]
    Tool { file: PathBuf, reason: String },
}

pub(crate) type Result<T> = std::result::Result<T, Error>;

fn read<Request: DeserializeOwned>() -> Result<Request> {
    let mut input = String::new();
    std::io::stdin()
        .read_to_string(&mut input)
        .map_err(Error::Input)?;
    serde_json::from_str(&input).map_err(Error::Request)
}

fn print(plan: &impl Serialize) -> Result<()> {
    println!("{}", serde_json::to_string(plan).map_err(Error::Encode)?);
    Ok(())
}

fn run(name: &str) -> Result<()> {
    match name {
        PACKAGE => print(&publication::plan(publication::Kind::Package, &read()?)?),
        PUBLISH => print(&publication::plan(publication::Kind::Publish, &read()?)?),
        TEST => print(&integration::plan(&read()?)?),
        _ => Err(Error::Usage),
    }
}

/// Prints the plan the command line `arguments` ask for; `None` when they are another command's.
pub(crate) fn command(arguments: &[OsString]) -> Option<ExitCode> {
    let (first, rest) = arguments.split_first()?;
    let is_other_command = first != COMMAND;
    if is_other_command {
        return None;
    }
    let result = match rest {
        [name] => name.to_str().ok_or(Error::Usage).and_then(run),
        _ => Err(Error::Usage),
    };
    Some(match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    })
}
