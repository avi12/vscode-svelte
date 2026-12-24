//! What stops the support table.

use vscode_report::FileError;

/// The table's result.
pub type Result<T> = std::result::Result<T, Error>;

/// What stops the table.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    /// A file could not be read or written.
    #[error(transparent)]
    File(#[from] FileError),
    /// A data file is malformed.
    #[error("{name} is malformed: {source}")]
    Data {
        /// The file.
        name: &'static str,
        /// What is wrong with it.
        source: serde_json::Error,
    },
    /// The list of proposals has no line that is one.
    #[error("no finished proposal is in that file; give it TC39's finished-proposals.md")]
    NoProposals,
    /// What is wrong with the map: one line each.
    #[error("{}", .0.join("\n"))]
    Problems(Vec<String>),
}
