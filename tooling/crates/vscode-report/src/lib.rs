//! A Markdown report that is written from data, and compared with the committed file by a check.
//! `PARITY.md` and the support table of the guide are two of them.

use std::fs;
use std::path::{Path, PathBuf};

/// How many hyphens make a table's rule.
const RULE_WIDTH: usize = 3;

/// What a run does with the report.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// Writes it.
    Write,
    /// Writes nothing and tells when it differs from what the sources produce.
    Check,
}

/// A file that could not be read or written.
#[derive(Debug, thiserror::Error)]
#[error("{action} {}: {source}", path.display())]
pub struct FileError {
    /// What was being done.
    action: &'static str,
    /// The file.
    path: PathBuf,
    /// Why it failed.
    source: std::io::Error,
}

/// The text of `path`.
pub fn read(path: &Path) -> Result<String, FileError> {
    fs::read_to_string(path).map_err(|source| FileError {
        action: "cannot read",
        path: path.to_path_buf(),
        source,
    })
}

/// Writes `text` to `path`.
pub fn write(path: &Path, text: &str) -> Result<(), FileError> {
    fs::write(path, text).map_err(|source| FileError {
        action: "cannot write",
        path: path.to_path_buf(),
        source,
    })
}

/// A Markdown table, whose padding is the formatter's to add.
#[must_use]
pub fn table(head: &[&str], body: &[Vec<String>]) -> String {
    let rule = vec!["-".repeat(RULE_WIDTH); head.len()];
    let head: Vec<String> = head.iter().map(|cell| (*cell).to_owned()).collect();
    [head, rule]
        .iter()
        .chain(body)
        .map(|cells| format!("| {} |", cells.join(" | ")))
        .collect::<Vec<_>>()
        .join("\n")
}

/// Line endings and table padding are the formatter's to choose.
fn unpadded(markdown: &str) -> String {
    let mut text = String::with_capacity(markdown.len());
    let mut hyphens = 0_usize;
    let flush = |text: &mut String, hyphens: &mut usize| {
        // A run of three or more is a table's rule, whatever its width
        let is_rule = *hyphens >= RULE_WIDTH;
        let kept = if is_rule { RULE_WIDTH } else { *hyphens };
        text.push_str(&"-".repeat(kept));
        *hyphens = 0;
    };
    for character in markdown
        .chars()
        .filter(|found| !matches!(found, ' ' | '\t' | '\r'))
    {
        let is_hyphen = character == '-';
        if is_hyphen {
            hyphens += 1;
        } else {
            flush(&mut text, &mut hyphens);
            text.push(character);
        }
    }
    flush(&mut text, &mut hyphens);
    text
}

/// Writes `report` to `path`, or tells whether the file there says the same.
pub fn settle(path: &Path, report: &str, mode: Mode) -> Result<bool, FileError> {
    match mode {
        Mode::Write => write(path, report).map(|()| true),
        Mode::Check => Ok(unpadded(&read(path)?) == unpadded(report)),
    }
}

#[cfg(test)]
mod tests {
    use crate::{settle, table, unpadded, Mode};

    #[test]
    fn padding_and_line_endings_do_not_count() {
        assert_eq!(unpadded("| a |  b |\r\n| ------- | - |"), "|a|b|\n|---|-|");
        assert_eq!(unpadded("a - b -- c --- d"), "a-b--c---d");
        assert_eq!(unpadded("x-----"), "x---");
    }

    #[test]
    fn a_check_tells_a_report_that_differs_and_writes_nothing() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("report.md");
        let report = table(&["a", "b"], &[vec!["1".to_owned(), "2".to_owned()]]);
        assert!(settle(&path, &report, Mode::Check).is_err());
        assert!(settle(&path, &report, Mode::Write).unwrap());
        assert!(settle(&path, &report.replace(" | ", "   |  "), Mode::Check).unwrap());
        assert!(!settle(&path, "other", Mode::Check).unwrap());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), report);
    }
}
