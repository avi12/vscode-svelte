//! The steps of `build`, and of `dev`'s first pass, that need no `JavaScript`: Node evaluates the
//! entrypoints and runs Vite, then hands plain data here.
//!
//! `vscode-dev build manifest` writes what the entrypoints declare into the `package.json` of the
//! current folder; `vscode-dev build declare` reads what the entrypoints' definitions declare; `vscode-dev build
//! ship` copies the dependencies the bundles require into a
//! `node_modules` beside them. Each reads its request as JSON on standard input and prints its
//! answer.

use std::ffi::OsString;
use std::io::read_to_string;
use std::path::Path;
use std::process::ExitCode;

use serde::de::DeserializeOwned;

use crate::error::{Error, Result};

mod declared;
mod error;
mod manifest;
mod ship;

/// The word on the command line that names a step.
const COMMAND: &str = "build";

/// What to do.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Step {
    Manifest,
    Declare,
    Ship,
}

impl Step {
    fn named(name: &str) -> Option<Self> {
        match name {
            "manifest" => Some(Self::Manifest),
            "declare" => Some(Self::Declare),
            "ship" => Some(Self::Ship),
            _ => None,
        }
    }
}

/// Runs the step the command line `arguments` name, in the current folder; `None` when they are
/// another command's.
pub fn command(arguments: &[OsString]) -> Option<ExitCode> {
    let (first, rest) = arguments.split_first()?;
    let is_other_command = first != COMMAND;
    if is_other_command {
        return None;
    }

    let answer = read_to_string(std::io::stdin())
        .map_err(Error::Input)
        .and_then(|input| match rest {
            [name] => {
                let step = name.to_str().and_then(Step::named).ok_or(Error::Usage)?;
                run(step, Path::new("."), &input)
            }
            _ => Err(Error::Usage),
        });
    Some(match answer {
        Ok(answer) => {
            println!("{answer}");
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    })
}

/// Runs `step` on the extension in `root` with the JSON request `input`, and returns the JSON
/// answer.
fn run(step: Step, root: &Path, input: &str) -> Result<String> {
    let answer = match step {
        Step::Manifest => serde_json::to_string(&manifest::write(root, &request(input)?)?),
        Step::Declare => serde_json::to_string(&declared::declare(&request(input)?)?),
        Step::Ship => serde_json::to_string(&ship::ship(&request(input)?)?),
    };
    answer.map_err(Error::Encode)
}

fn request<T: DeserializeOwned>(input: &str) -> Result<T> {
    serde_path_to_error::deserialize(&mut serde_json::Deserializer::from_str(input))
        .map_err(|error| Error::Request(error.to_string()))
}
