//! What stops the dev loop, or one step of it.

use std::path::{Path, PathBuf};

pub(crate) type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, thiserror::Error)]
pub(crate) enum Error {
    #[error(
        "Usage: vscode-dev [start <example or extension folder> | install | check <manifest|i18n|entries> [--entrypoints <folder>] | gen api [--check]] [--extensions-dir <folder>]"
    )]
    Usage,
    #[error("No package.json in {}; run it in the extension folder", .0.display())]
    NoManifest(PathBuf),
    #[error("{action}: {source}")]
    Io {
        action: &'static str,
        source: std::io::Error,
    },
    #[error("{action} {}: {source}", path.display())]
    File {
        action: &'static str,
        path: PathBuf,
        source: std::io::Error,
    },
    #[error("Install the packaged extension once first; {id} is not in {}", folder.display())]
    NotInstalled { id: String, folder: PathBuf },
    #[error("{}: {reason}", file.display())]
    Manifest { file: PathBuf, reason: String },
    #[error("{0}")]
    Api(vscode_api::Error),
    #[error("{0}")]
    Transpile(crate::install::Failures),
    #[error("{} and {} would both be the module {}", typescript.display(), commonjs.display(), commonjs.display())]
    Colliding {
        typescript: PathBuf,
        commonjs: PathBuf,
    },
    #[error("cannot write JSON: {0}")]
    Encode(serde_json::Error),
    #[error("cannot watch {}: {source}", path.display())]
    Watch {
        path: PathBuf,
        source: notify::Error,
    },
    #[error("unreadable answer of a task: {0}")]
    Answer(String),
    /// A task or setup step failed, and said why itself.
    #[error("{0} failed; see its output above")]
    Failed(&'static str),
}

impl Error {
    /// Names what an input or output error was met in.
    pub(crate) fn context(action: &'static str) -> impl FnOnce(std::io::Error) -> Self {
        move |source| Self::Io { action, source }
    }

    /// What is wrong with the contents of `file`.
    pub(crate) fn invalid(file: &Path, reason: impl Into<String>) -> Self {
        Self::Manifest {
            file: file.to_path_buf(),
            reason: reason.into(),
        }
    }

    /// Names what was done to which file when an input or output error was met.
    pub(crate) fn on(action: &'static str, path: &Path) -> impl FnOnce(std::io::Error) -> Self {
        let path = path.to_path_buf();
        move |source| Self::File {
            action,
            path,
            source,
        }
    }
}
