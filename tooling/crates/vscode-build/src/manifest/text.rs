//! A manifest as text, written as `JSON.stringify` writes it and shaped like the file it replaces.

use serde::Serialize;
use serde_json::ser::{PrettyFormatter, Serializer};
use serde_json::{Map, Number, Value};

const DEFAULT_INDENT: &str = "  ";
/// The longest indent `JSON.stringify` takes.
const LONGEST_INDENT: usize = 10;
/// Whole numbers up to this are exact as floating point, and `JavaScript` writes them without a
/// fraction.
const LARGEST_EXACT: f64 = 9_007_199_254_740_992.0;

/// `manifest` as text, indented and ended as `text` is.
pub(super) fn written_like(
    manifest: Map<String, Value>,
    text: &str,
) -> Result<String, serde_json::Error> {
    let manifest = as_javascript(Value::Object(manifest));
    let mut bytes = Vec::with_capacity(text.len());
    let formatter = PrettyFormatter::with_indent(indent_of(text).as_bytes());
    manifest.serialize(&mut Serializer::with_formatter(&mut bytes, formatter))?;
    bytes.push(b'\n');
    let next = String::from_utf8(bytes).map_err(serde::ser::Error::custom)?;
    Ok(if text.contains("\r\n") {
        next.replace('\n', "\r\n")
    } else {
        next
    })
}

/// The spaces and tabs before the first indented key.
fn indent_of(text: &str) -> &str {
    text.split('\n')
        .skip(1)
        .find_map(|line| {
            let key = line.trim_start_matches([' ', '\t']);
            let indent = line.strip_suffix(key)?;
            let is_indented_key = !indent.is_empty() && key.starts_with('"');
            is_indented_key.then_some(indent)
        })
        .map_or(DEFAULT_INDENT, |indent| {
            indent.get(..LONGEST_INDENT).unwrap_or(indent)
        })
}

/// `1.0` is written `1`, as `JavaScript` has one kind of number.
fn as_javascript(value: Value) -> Value {
    match value {
        Value::Number(number) => Value::Number(whole(&number).unwrap_or(number)),
        Value::Array(items) => items.into_iter().map(as_javascript).collect(),
        Value::Object(fields) => Value::Object(
            fields
                .into_iter()
                .map(|(key, field)| (key, as_javascript(field)))
                .collect(),
        ),
        other => other,
    }
}

/// The number as an integer, when it is a floating point one without a fraction.
fn whole(number: &Number) -> Option<Number> {
    let float = number.as_f64().filter(|_| number.is_f64())?;
    let is_whole = float.fract() == 0.0 && float.abs() <= LARGEST_EXACT;
    if !is_whole {
        return None;
    }
    format!("{float:.0}").parse::<i64>().ok().map(Number::from)
}
