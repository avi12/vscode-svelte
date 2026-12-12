//! What stops a step.

use std::path::{Path, PathBuf};

pub(crate) type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, thiserror::Error)]
pub(crate) enum Error {
    #[error("Usage: vscode-dev build <manifest|declare|ship>")]
    Usage,
    #[error("cannot read the request: {0}")]
    Input(std::io::Error),
    /// The request on standard input is not what the step takes.
    #[error("unreadable request: {0}")]
    Request(String),
    /// A file could not be read, written or removed.
    #[error("{action} {}: {source}", path.display())]
    File {
        action: &'static str,
        path: PathBuf,
        source: std::io::Error,
    },
    /// A file's contents are not what they have to be.
    #[error("{}: {reason}", file.display())]
    Invalid { file: PathBuf, reason: String },
    /// Two entrypoints declare the same menu entry.
    #[error("Two entrypoints declare the menu entry {0}")]
    RepeatedMenuEntry(String),
    /// A definition does not have the shape its kind takes.
    #[error("the {kind} definition is unreadable: {reason}")]
    Definition { kind: String, reason: String },
    /// A command declares an icon, which the palette would show beside no title.
    #[error("The command {0} declares an icon without a title")]
    IconWithoutTitle(String),
    /// A setting has no default to show.
    #[error("The setting {0} needs a default")]
    NoDefault(String),
    /// Two entrypoints declare one name.
    #[error("Two entrypoints declare the {what} {name}")]
    Repeated { what: &'static str, name: String },
    /// A declaration names what is none of the values it may.
    #[error("Unknown {what}: {value}")]
    Unknown { what: &'static str, value: String },
    /// A required dependency of a shipped package is missing.
    #[error("{name}, a dependency of {}, is not installed", folder.display())]
    Missing { name: String, folder: PathBuf },
    /// The configuration ships a package that is missing.
    #[error("shippedDependencies names {0}, which is not installed")]
    NotInstalled(String),
    /// Two bundles resolve one name to two folders.
    #[error(
        "The bundles require two copies of {name}, {} and {}: install one version of it",
        first.display(),
        second.display()
    )]
    TwoCopies {
        name: String,
        first: PathBuf,
        second: PathBuf,
    },
    /// A `node_modules` no build wrote is where the dependencies would go.
    #[error(
        "{names} ship in {}, which exists and no build wrote: put the bundle in a folder of its own, such as out/",
        folder.display()
    )]
    ForeignFolder { names: String, folder: PathBuf },
    /// The answer could not be written as JSON.
    #[error("cannot write JSON: {0}")]
    Encode(serde_json::Error),
}

impl Error {
    /// Names what an input or output error was met in.
    pub(crate) fn file<'a>(
        action: &'static str,
        path: &'a Path,
    ) -> impl FnOnce(std::io::Error) -> Self + 'a {
        move |source| Self::File {
            action,
            path: path.to_path_buf(),
            source,
        }
    }

    /// What is wrong with the contents of `file`.
    pub(crate) fn invalid(file: &Path, reason: impl Into<String>) -> Self {
        Self::Invalid {
            file: file.to_path_buf(),
            reason: reason.into(),
        }
    }
}
