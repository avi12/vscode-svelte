//! What stops the generator.

use std::path::PathBuf;

/// The generator's result.
pub type Result<T> = std::result::Result<T, Error>;

/// What was being done to a file when it failed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileAction {
    /// Reading it.
    Read,
    /// Creating its folder.
    Create,
    /// Writing it.
    Write,
    /// Removing it.
    Remove,
}

impl std::fmt::Display for FileAction {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(match self {
            Self::Read => "cannot read",
            Self::Create => "cannot create",
            Self::Write => "cannot write",
            Self::Remove => "cannot remove",
        })
    }
}

/// What stops the generator.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    /// A file could not be read or written.
    #[error("{action} {}: {source}", path.display())]
    File {
        /// What was being done.
        action: FileAction,
        /// The file.
        path: PathBuf,
        /// Why not.
        source: std::io::Error,
    },
    /// The decision table is not the JSON it should be.
    #[error("{}: {source}", path.display())]
    Decisions {
        /// The table.
        path: PathBuf,
        /// What is wrong.
        source: serde_json::Error,
    },
    /// A declaration file has syntax errors.
    #[error("{name}: cannot parse: {reason}")]
    Syntax {
        /// The file or proposal.
        name: String,
        /// The first error.
        reason: String,
    },
    /// The decision table names members the API does not declare.
    #[error("decisions.json names members the API does not declare: {}", .0.join(", "))]
    UnknownDecisions(Vec<String>),
    /// A namespace the generator has no folder for.
    #[error("namespace {0} has no folder: add it to NAMESPACE_GROUPS in tooling/crates/vscode-api/src/build.rs")]
    NoGroup(String),
    /// A nested namespace, which has no rule yet.
    #[error("{0}: a nested namespace has no rule yet")]
    NestedNamespace(String),
    /// The bundle of proposed API files has no proposal marker.
    #[error("the proposed API bundle has no `//// proposal:` section")]
    EmptyBundle,
    /// The schema holds something the TypeScript emitter does not know.
    #[error("schema: {0}")]
    Schema(String),
    /// A value cannot be written as JSON.
    #[error("cannot write JSON: {0}")]
    Encode(serde_json::Error),
    /// Generated files differ from what the sources produce.
    #[error("out of date, run bun run gen:api:\n{}", .0.join("\n"))]
    Drift(Vec<String>),
}
