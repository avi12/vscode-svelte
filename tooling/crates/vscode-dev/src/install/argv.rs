//! The fallback for an extension whose proposed API the built-in companions could not keep: VS
//! Code's `argv.json` takes an `enable-proposed-api` list of extension ids, read once at startup.
//!
//! Written only with the user's explicit consent, and by editing the text where it stands: the file
//! is JSON with comments and trailing commas, which VS Code writes with a block of commented
//! advice, so it is never parsed and printed again.

use std::fs;
use std::io;
use std::path::Path;

use crate::command::Options;
use crate::install::argv::scan::{scan, Layout, Token};
use crate::install::files::write_if_different;
use crate::install::{manifest, Installed};
use crate::support::error::{Error, Result};
use crate::support::names::key;

/// The file VS Code reads beside its extensions folder.
const FILE_NAME: &str = "argv.json";
/// The key that holds the list.
const LIST_KEY: &str = "enable-proposed-api";
/// What a key added to the object is indented with, as VS Code's own `argv.json` is.
const INDENT: &str = "    ";
/// What is told once the list changed, which VS Code reads only as it starts.
pub(crate) const RESTART_NOTICE: &str =
    "argv.json changed: restart VS Code once for --enable-proposed-api to apply";

mod scan;

/// Whether the user agreed to have their `argv.json` changed.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) enum Consent {
    Given,
    #[default]
    Withheld,
}

/// What [`enable_proposed_api`] came to.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Argv {
    /// No consent: the file was not touched.
    Declined,
    /// Every id was listed already.
    Unchanged,
    /// The file lists these ids now, which needs a restart.
    Written { added: Vec<String> },
}

impl Argv {
    /// The line the change is told with, if it is told at all.
    pub(crate) const fn notice(&self) -> Option<&'static str> {
        match self {
            Self::Written { .. } => Some(RESTART_NOTICE),
            Self::Declined | Self::Unchanged => None,
        }
    }
}

/// `ids` that `listed` lacks, each once, without regard to case, which VS Code ignores too.
fn missing(listed: &[String], ids: &[String]) -> Vec<String> {
    let mut added: Vec<String> = Vec::new();
    for id in ids {
        let is_known = listed
            .iter()
            .chain(&added)
            .any(|known| known.eq_ignore_ascii_case(id));
        if !is_known {
            added.push(id.clone());
        }
    }
    added
}

/// `text` with `insert` put at `at`.
fn inserted(text: &str, offset: usize, insert: &str) -> Option<String> {
    Some(format!(
        "{}{insert}{}",
        text.get(..offset)?,
        text.get(offset..)?
    ))
}

/// The text of `ids` as the items of an array.
fn items(ids: &[String]) -> String {
    let quoted: Vec<String> = ids.iter().map(|id| format!("\"{id}\"")).collect();
    quoted.join(", ")
}

/// `text` with `added` in the list, which is made where it is not.
fn with_ids(text: &str, layout: &Layout, added: &[String]) -> Option<String> {
    let listed = items(added);
    let Some(list) = &layout.list else {
        let entry = format!("{INDENT}\"{LIST_KEY}\": [{listed}]");
        let insert = match layout.last.token {
            Token::OpenObject => format!("\n{entry}\n"),
            Token::Comma => format!("\n{entry}"),
            _ => format!(",\n{entry}"),
        };
        return inserted(text, layout.last.end, &insert);
    };
    let insert = match list.last.token {
        Token::OpenList => listed,
        Token::Comma => format!(" {listed}"),
        _ => format!(", {listed}"),
    };
    inserted(text, list.last.end, &insert)
}

/// A new file that lists `ids`.
fn fresh(ids: &[String]) -> String {
    format!("{{\n{INDENT}\"{LIST_KEY}\": [{}]\n}}\n", items(ids))
}

/// Adds `ids` to the `enable-proposed-api` list of the `argv.json` at `file`, which is created if
/// it is missing, keeping every comment and every id already there. Nothing is written without
/// `consent`.
pub(crate) fn enable_proposed_api(file: &Path, ids: &[String], consent: Consent) -> Result<Argv> {
    let is_withheld = consent == Consent::Withheld;
    if is_withheld {
        return Ok(Argv::Declined);
    }
    let text = match fs::read_to_string(file) {
        Ok(text) => text,
        Err(error) if error.kind() == io::ErrorKind::NotFound => String::new(),
        Err(error) => return Err(Error::on("cannot read", file)(error)),
    };
    let layout = if text.trim().is_empty() {
        None
    } else {
        Some(scan(&text).map_err(|reason| Error::invalid(file, reason))?)
    };
    let listed = layout
        .as_ref()
        .and_then(|found| found.list.as_ref())
        .map_or_default(|list| list.ids.as_slice());
    let added = missing(listed, ids);
    if added.is_empty() {
        return Ok(Argv::Unchanged);
    }
    let next = match &layout {
        None => fresh(&added),
        Some(found) => with_ids(&text, found, &added)
            .ok_or_else(|| Error::invalid(file, "its brackets are not where they were read"))?,
    };
    write_if_different(file, next.as_bytes())?;
    Ok(Argv::Written { added })
}

/// The id the installed extension runs under: its successor's after a rename.
fn installed_id(installed: &Installed) -> Result<String> {
    if let Some(renamed) = &installed.renamed {
        return Ok(renamed.clone());
    }
    let own = manifest::identity(&manifest::read(&installed.folder)?, &installed.folder)?;
    Ok(format!("{}.{}", own.publisher, own.name))
}

/// Lists the installed extension in `argv.json`, beside the extensions folder, when the user gave
/// consent and the extension declares proposed APIs its code may call; returns the line to tell.
/// The contributions the proposals gate live in a built-in companion and need none of this: it is
/// the fallback for the extension's own code.
pub(crate) fn apply(options: &Options, installed: &Installed) -> Result<Option<&'static str>> {
    let is_withheld = options.consent == Consent::Withheld;
    if is_withheld {
        return Ok(None);
    }
    let source = manifest::read(&options.root)?;
    let is_declared = source
        .get(key::API_PROPOSALS)
        .and_then(serde_json::Value::as_array)
        .is_some_and(|names| !names.is_empty());
    let Some(home) = options
        .extensions_directory
        .parent()
        .filter(|_| is_declared)
    else {
        return Ok(None);
    };
    let id = installed_id(installed)?;
    let outcome = enable_proposed_api(&home.join(FILE_NAME), &[id], options.consent)?;
    Ok(outcome.notice())
}

#[cfg(test)]
mod tests;
