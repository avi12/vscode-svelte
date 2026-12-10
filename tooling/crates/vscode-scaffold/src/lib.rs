//! The one-shot file work of vscode-svelte, which `vscode-dev` runs by these words:
//!
//! `create <name> --version <version>` makes a new extension in the current folder;
//! `vsix add <package> [<file> <name in the package>]...` adds files to a VSIX;
//! `file-size [--update | --init]` fails a source file that grew past the size limit;
//! `pack` proves the npm tarball of the current folder;
//! `release platform-package <platform> <arch> <binaries> <output> <version>`,
//! `release set-version <version>` and `release bin-modules [--clean]` are the release's steps.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

mod create;
mod distribution;
mod file_size;
mod pack;
mod release;
mod vsix;

const USAGE: &str = "Usage: vscode-dev <create <name> --version <version> | vsix add <package> [<file> <name>]... | file-size [--update | --init] | pack | release <platform-package <platform> <arch> <binaries> <output> <version> | set-version <version> | bin-modules [--clean]>>";

type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, thiserror::Error)]
enum Error {
    #[error("{USAGE}")]
    Usage,
    #[error("{action} {}: {source}", path.display())]
    File {
        action: &'static str,
        path: PathBuf,
        source: std::io::Error,
    },
    #[error("{0}")]
    Invalid(String),
}

impl Error {
    /// Names the file an input or output error was met in.
    fn file<'path>(
        action: &'static str,
        path: &'path Path,
    ) -> impl FnOnce(std::io::Error) -> Self + 'path {
        move |source| Self::File {
            action,
            path: path.to_path_buf(),
            source,
        }
    }
}

fn read(path: &Path) -> Result<String> {
    std::fs::read_to_string(path).map_err(Error::file("cannot read", path))
}

fn write(path: &Path, contents: impl AsRef<[u8]>) -> Result<()> {
    std::fs::write(path, contents).map_err(Error::file("cannot write", path))
}

/// `value` as `JSON.stringify(value, null, 2)` and a final newline spell it.
fn pretty_json(value: &serde_json::Value) -> Result<String> {
    let text =
        serde_json::to_string_pretty(value).map_err(|error| Error::Invalid(error.to_string()))?;
    Ok(format!("{text}\n"))
}

/// The arguments as text, which every word of these commands is.
fn words(arguments: &[OsString]) -> Result<Vec<&str>> {
    arguments
        .iter()
        .map(|argument| argument.to_str().ok_or(Error::Usage))
        .collect()
}

/// The words that choose the work.
#[derive(Debug, Clone, Copy)]
enum Command {
    Create,
    Vsix,
    FileSize,
    Pack,
    Release,
}

impl Command {
    fn named(word: &str) -> Option<Self> {
        match word {
            "create" => Some(Self::Create),
            "vsix" => Some(Self::Vsix),
            "file-size" => Some(Self::FileSize),
            "pack" => Some(Self::Pack),
            "release" => Some(Self::Release),
            _ => None,
        }
    }

    fn run(self, arguments: &[OsString], folder_variable: &str) -> Result<ExitCode> {
        let folder = std::env::current_dir().map_err(Error::file(
            "cannot read the current folder",
            Path::new("."),
        ))?;
        match self {
            Self::Create => create::command(&folder, arguments),
            Self::Vsix => vsix::command(arguments),
            Self::FileSize => file_size::command(&folder, arguments),
            Self::Pack => pack::command(&folder, arguments, folder_variable),
            Self::Release => release::command(&folder, arguments),
        }
    }
}

/// Does what `arguments` ask for when their first word is one of this crate's, in the current
/// folder; `None` leaves them to the caller. `folder_variable` is the environment variable by which
/// this program is told vscode-svelte's folder.
pub fn run(arguments: &[OsString], folder_variable: &str) -> Option<ExitCode> {
    let (first, rest) = arguments.split_first()?;
    let command = Command::named(first.to_str()?)?;
    Some(command.run(rest, folder_variable).unwrap_or_else(|error| {
        eprintln!("{error}");
        ExitCode::FAILURE
    }))
}
