//! Finding message keys in text.

use serde_json::Value;

const CHROME_OPENING: &str = "__MSG_";
const CHROME_CLOSING: &str = "__";
const FUNCTION: &str = "getMessage";
const OPTIONAL: &str = "?.";
const QUOTES: [char; 3] = ['"', '\'', '`'];
const LINE_COMMENT: &str = "//";
const BLOCK_COMMENT: &str = "/*";
const BLOCK_COMMENT_END: &str = "*/";

fn is_key_character(character: char) -> bool {
    character.is_ascii_alphanumeric() || character == '_' || character == '@'
}

/// The key `text` starts with, and what follows it.
fn split_key(text: &str) -> (&str, &str) {
    let end = text
        .find(|character| !is_key_character(character))
        .unwrap_or(text.len());
    text.split_at(end)
}

/// The keys `text` names as `__MSG_key__`.
fn chrome_references(text: &str) -> impl Iterator<Item = &str> {
    text.match_indices(CHROME_OPENING)
        .filter_map(move |(position, opening)| {
            let after = text.get(position + opening.len()..)?;
            let (run, _) = split_key(after);
            // The longest key that a closing follows, as a greedy match takes
            let key = run.get(..run.rfind(CHROME_CLOSING)?)?;
            (!key.is_empty()).then_some(key)
        })
}

/// The key of a text that is wholly VS Code's `%key%`.
fn vs_code_reference(text: &str) -> Option<&str> {
    let key = text.strip_prefix('%')?.strip_suffix('%')?;
    let is_key = !key.is_empty()
        && key
            .chars()
            .all(|one| one.is_ascii_alphanumeric() || matches!(one, '_' | '.' | '-'));
    is_key.then_some(key)
}

/// The keys a manifest's values refer to, in the order met, each once.
pub(super) fn manifest_references<'a>(values: impl Iterator<Item = &'a Value>) -> Vec<String> {
    let mut keys: Vec<String> = Vec::new();
    let mut pending: Vec<&Value> = values.collect();
    pending.reverse();
    while let Some(next) = pending.pop() {
        match next {
            Value::String(text) => {
                for key in chrome_references(text).chain(vs_code_reference(text)) {
                    if !keys.iter().any(|known| known == key) {
                        keys.push(key.to_owned());
                    }
                }
            }
            Value::Array(items) => pending.extend(items.iter().rev()),
            Value::Object(entries) => pending.extend(entries.values().rev()),
            Value::Null | Value::Bool(_) | Value::Number(_) => {}
        }
    }
    keys
}

/// `text` after the white space and the comments it starts with.
fn skip_trivia(text: &str) -> &str {
    let mut rest = text.trim_start();
    loop {
        let after = if let Some(comment) = rest.strip_prefix(LINE_COMMENT) {
            comment.split_once('\n').map(|(_, after)| after)
        } else if let Some(comment) = rest.strip_prefix(BLOCK_COMMENT) {
            comment
                .split_once(BLOCK_COMMENT_END)
                .map(|(_, after)| after)
        } else {
            return rest;
        };
        rest = after.unwrap_or_default().trim_start();
    }
}

/// The arguments of the call that `after` makes of the function whose name is right before it: `(`,
/// `?.(`, or either behind the `"]` of a computed name.
fn arguments(after: &str) -> Option<&str> {
    let named = after
        .strip_prefix(QUOTES)
        .and_then(|rest| skip_trivia(rest).strip_prefix(']'))
        .unwrap_or(after);
    let called = skip_trivia(named);
    let called = called
        .strip_prefix(OPTIONAL)
        .map_or(called, |rest| skip_trivia(rest));
    called.strip_prefix('(').map(skip_trivia)
}

/// The keys `source` asks `getMessage` for by string literal.
pub(super) fn message_keys(source: &str) -> Vec<String> {
    source
        .split(FUNCTION)
        .skip(1)
        .filter_map(|after| {
            let quoted = arguments(after)?.strip_prefix(QUOTES)?;
            let (key, rest) = split_key(quoted);
            let is_literal = !key.is_empty() && rest.starts_with(QUOTES);
            is_literal.then(|| key.to_owned())
        })
        .collect()
}
