//! Writes `package.nls*.json` from the catalogs and `%key%` into the manifest, which VS Code
//! resolves; the build and the dev loop ask for it as `vscode-dev sync i18n`.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::Deserialize;
use serde_json::{Map, Value};
use vscode_sources::MANIFEST_FILE;

use crate::check::i18n::{catalog_files, report, Locale, Manifest};
use crate::support::error::{Error, Result};
use crate::support::schema;

const DOLLAR: char = '$';
const UNUSED_POSITION: char = '0';
const MESSAGE_OPENING: &str = "__MSG_";
const MESSAGE_CLOSING: &str = "__";

#[derive(Deserialize)]
struct Placeholder {
    content: String,
}

#[derive(Deserialize)]
struct Entry {
    message: String,
    #[serde(default)]
    placeholders: BTreeMap<String, Placeholder>,
}

fn is_name_character(character: char) -> bool {
    character.is_ascii_alphanumeric() || matches!(character, '_' | '@')
}

/// The placeholder name `text` starts with when a dollar sign closes it, and what follows.
fn split_name(text: &str) -> Option<(&str, &str)> {
    let end = text
        .find(|character| !is_name_character(character))
        .unwrap_or(text.len());
    let (name, rest) = text.split_at(end);
    let after = rest.strip_prefix(DOLLAR)?;
    (!name.is_empty()).then_some((name, after))
}

/// Fills a message in as chrome.i18n's `getMessage` does with no substitutions, which is how a
/// manifest reads it: a named placeholder is its content (one the entry does not declare is
/// empty), `$1`..`$9` are empty, `$$` is `$` and `$0` stays as written. The runtime's
/// `formatMessage` in `src/i18n/syntax/format.ts` does the same for a call with substitutions.
fn format_message(entry: &Entry) -> String {
    let named: BTreeMap<String, &str> = entry
        .placeholders
        .iter()
        .map(|(name, placeholder)| (name.to_lowercase(), placeholder.content.as_str()))
        .collect();
    let mut result = String::new();
    let mut rest = entry.message.as_str();
    while let Some(position) = rest.find(DOLLAR) {
        let (before, from_dollar) = rest.split_at(position);
        result.push_str(before);
        let after = from_dollar.strip_prefix(DOLLAR).unwrap_or_default();
        let mut characters = after.chars();
        rest = match characters.next() {
            Some(DOLLAR) => {
                result.push(DOLLAR);
                characters.as_str()
            }
            Some(digit) if digit.is_ascii_digit() => {
                let is_unused_position = digit == UNUSED_POSITION;
                if is_unused_position {
                    result.push(DOLLAR);
                    result.push(digit);
                }
                characters.as_str()
            }
            _ => {
                let Some((name, remainder)) = split_name(after) else {
                    result.push(DOLLAR);
                    rest = after;
                    continue;
                };
                let content = named.get(&name.to_lowercase()).copied().unwrap_or_default();
                result.push_str(&without_positions(content));
                remainder
            }
        };
    }
    result.push_str(rest);
    result
}

/// `text` without its `$1`..`$9`.
fn without_positions(text: &str) -> String {
    let mut result = String::new();
    let mut characters = text.chars().peekable();
    while let Some(character) = characters.next() {
        let is_position = character == DOLLAR
            && characters
                .peek()
                .is_some_and(|next| ('1'..='9').contains(next));
        if is_position {
            characters.next();
        } else {
            result.push(character);
        }
    }
    result
}

/// `__MSG_key__` anywhere in `text` as VS Code's `%key%`.
fn to_nls_references(text: &str) -> String {
    let mut result = String::new();
    let mut rest = text;
    while let Some(position) = rest.find(MESSAGE_OPENING) {
        let (before, from_opening) = rest.split_at(position);
        let after = from_opening
            .strip_prefix(MESSAGE_OPENING)
            .unwrap_or_default();
        let end = after
            .find(|character| !is_name_character(character))
            .unwrap_or(after.len());
        let run = after.get(..end).unwrap_or_default();
        // The longest key a closing follows, as a greedy match takes
        let key = run
            .rfind(MESSAGE_CLOSING)
            .and_then(|closing| run.get(..closing))
            .filter(|key| !key.is_empty());
        result.push_str(before);
        let Some(key) = key else {
            result.push_str(MESSAGE_OPENING);
            rest = after;
            continue;
        };
        result.push('%');
        result.push_str(key);
        result.push('%');
        rest = after
            .get(key.len() + MESSAGE_CLOSING.len()..)
            .unwrap_or_default();
    }
    result.push_str(rest);
    result
}

fn nls_file(root: &Path, locale: &Locale, default_locale: &Locale) -> PathBuf {
    let is_default = locale == default_locale;
    if is_default {
        return root.join("package.nls.json");
    }
    root.join(format!(
        "package.nls.{}.json",
        locale.to_string().replace('_', "-")
    ))
}

fn write_if_changed(file: PathBuf, text: &str, written: &mut Vec<PathBuf>) -> Result<()> {
    let is_current = fs::read_to_string(&file).is_ok_and(|found| found == text);
    if is_current {
        return Ok(());
    }
    fs::write(&file, text).map_err(Error::on("cannot write", &file))?;
    written.push(file);
    Ok(())
}

fn pretty(value: &Value) -> Result<String> {
    let text = serde_json::to_string_pretty(value).map_err(Error::Encode)?;
    Ok(format!("{text}\n"))
}

/// Writes `package.nls.json` (the default locale) and `package.nls.<locale>.json` for every other
/// catalog, with the messages the manifest refers to, and rewrites `__MSG_key__` in `package.json`
/// as `%key%`. Idempotent. Returns the files written; none when the extension has no catalogs or
/// names no default locale.
pub(crate) fn run(root: &Path) -> Result<Vec<PathBuf>> {
    let manifest_file = root.join(MANIFEST_FILE);
    let manifest_text =
        fs::read_to_string(&manifest_file).map_err(Error::on("cannot read", &manifest_file))?;
    let manifest: Value = schema::from_json(manifest_text.as_bytes())
        .map_err(|reason| Error::invalid(&manifest_file, reason))?;
    let Manifest { default_locale, .. } = schema::from_json(manifest_text.as_bytes())
        .map_err(|reason| Error::invalid(&manifest_file, reason))?;
    let files = catalog_files(root);
    let Some(default_locale) = default_locale.filter(|_| !files.is_empty()) else {
        return Ok(Vec::new());
    };
    let references = report(root)?.references;
    let mut written = Vec::new();
    for (locale, file) in files {
        let entries: BTreeMap<String, Entry> = schema::read_file(&file)?;
        let content: Map<String, Value> = references
            .iter()
            .filter_map(|key| {
                let entry = entries.get(key)?;
                Some((key.clone(), Value::String(format_message(entry))))
            })
            .collect();
        write_if_changed(
            nls_file(root, &locale, &default_locale),
            &pretty(&Value::Object(content))?,
            &mut written,
        )?;
    }
    // A manifest with no `__MSG_key__` keeps its own formatting
    let compact = serde_json::to_string(&manifest).map_err(Error::Encode)?;
    let replaced = to_nls_references(&compact);
    let has_references = replaced != compact;
    if has_references {
        let rewritten: Value = serde_json::from_str(&replaced).map_err(Error::Encode)?;
        write_if_changed(manifest_file, &pretty(&rewritten)?, &mut written)?;
    }
    Ok(written)
}

/// `format_message` of the entry `json` writes, for the tests.
#[cfg(test)]
pub(super) fn format_message_for_tests(json: &str) -> String {
    serde_json::from_str::<Entry>(json)
        .map_or_else(|error| error.to_string(), |entry| format_message(&entry))
}

/// `to_nls_references` of `text`, for the tests.
#[cfg(test)]
pub(super) fn to_nls_references_for_tests(text: &str) -> String {
    to_nls_references(text)
}
