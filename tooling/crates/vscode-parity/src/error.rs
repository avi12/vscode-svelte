//! What stops the parity check.

use std::path::PathBuf;

/// The check's result.
pub type Result<T> = std::result::Result<T, Error>;

/// What stops the check.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    /// A file could not be read or written.
    #[error("{action} {}: {source}", path.display())]
    File {
        /// What was being done.
        action: &'static str,
        /// The file.
        path: PathBuf,
        /// Why it failed.
        source: std::io::Error,
    },
    /// A declaration file does not parse.
    #[error("{name} does not parse: {reason}")]
    Syntax {
        /// The file.
        name: String,
        /// The first diagnostic.
        reason: String,
    },
    /// A file of the curated mapping, or the snapshot, is malformed.
    #[error("{name} is malformed: {source}")]
    Data {
        /// The file.
        name: &'static str,
        /// What is wrong with it.
        source: serde_json::Error,
    },
    /// A pattern of the mapping is not a regular expression.
    #[error("the pattern {pattern} is invalid: {source}")]
    Pattern {
        /// The pattern.
        pattern: String,
        /// What is wrong with it.
        source: Box<fancy_regex::Error>,
    },
    /// A pattern could not be matched.
    #[error("cannot match {name}: {source}")]
    Match {
        /// The name that was matched.
        name: String,
        /// Why it failed.
        source: Box<fancy_regex::Error>,
    },
    /// The package's exports could not be read.
    #[error("cannot read the package's exports: {0}")]
    Exports(String),
    /// A group of names declares the same name twice.
    #[error("{0} is named twice in one group of the mapping")]
    Duplicate(String),
    /// What is wrong with the mapping: one line each.
    #[error("{}", .0.join("\n"))]
    Problems(Vec<String>),
}
