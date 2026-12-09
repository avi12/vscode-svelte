//! What is wrong with a runtime module, said where it is.

use std::fmt;
use std::path::{Path, PathBuf};

use oxc_diagnostics::OxcDiagnostic;
use oxc_span::{LabeledSpan, Span};
use serde::Serialize;

/// One problem, at a line and column that count from 1, as an editor shows them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct Diagnostic {
    pub(crate) line: usize,
    pub(crate) column: usize,
    pub(crate) message: String,
}

impl Diagnostic {
    /// A problem at byte `offset` of `source`.
    pub(crate) fn located(source: &str, offset: u32, message: impl Into<String>) -> Self {
        let (line, column) = position(source, offset);
        Self {
            line,
            column,
            message: message.into(),
        }
    }

    /// A problem that covers `span`.
    pub(crate) fn spanning(source: &str, span: Span, message: impl Into<String>) -> Self {
        Self::located(source, span.start, message)
    }

    /// What the parser, the semantic analysis or the transformer said.
    pub(crate) fn from_oxc(source: &str, found: &OxcDiagnostic) -> Self {
        let offset = found.labels.first().map_or(0, LabeledSpan::offset);
        Self::located(source, offset, found.message.to_string())
    }
}

/// The line and the column, both from 1 and counted in characters, of byte `offset`.
fn position(source: &str, offset: u32) -> (usize, usize) {
    let end = usize::try_from(offset).unwrap_or(usize::MAX);
    let before = source.get(..end).unwrap_or(source);
    let line = before.matches('\n').count() + 1;
    let column = before
        .rsplit('\n')
        .next()
        .map_or(0, |last| last.chars().count())
        + 1;
    (line, column)
}

/// The problems of one file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct Failure {
    pub(crate) file: PathBuf,
    pub(crate) diagnostics: Vec<Diagnostic>,
}

impl Failure {
    pub(crate) fn new(file: &Path, diagnostics: Vec<Diagnostic>) -> Self {
        Self {
            file: file.to_path_buf(),
            diagnostics,
        }
    }
}

impl fmt::Display for Failure {
    fn fmt(&self, out: &mut fmt::Formatter<'_>) -> fmt::Result {
        for (i_found, found) in self.diagnostics.iter().enumerate() {
            let is_following = i_found > 0;
            if is_following {
                writeln!(out)?;
            }
            write!(
                out,
                "{}:{}:{}: {}",
                self.file.display(),
                found.line,
                found.column,
                found.message
            )?;
        }
        Ok(())
    }
}

/// The problems of every file that has some, by file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct Failures(pub(crate) Vec<Failure>);

impl fmt::Display for Failures {
    fn fmt(&self, out: &mut fmt::Formatter<'_>) -> fmt::Result {
        for (i_failure, failure) in self.0.iter().enumerate() {
            let is_following = i_failure > 0;
            if is_following {
                writeln!(out)?;
            }
            write!(out, "{failure}")?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use crate::install::transpile::diagnostic::position;

    #[test]
    fn lines_and_columns_count_from_one() {
        assert_eq!(position("ab\ncd", 0), (1, 1));
        assert_eq!(position("ab\ncd", 4), (2, 2));
        assert_eq!(position("é\nx", 3), (2, 1));
    }
}
