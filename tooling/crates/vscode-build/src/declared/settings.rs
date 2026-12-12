//! The settings a definition declares.

use serde::Deserialize;
use serde_json::Value;

use crate::declared::vocabulary::Vocabulary;
use crate::declared::{kind_of, parse};
use crate::error::{Error, Result};
use crate::manifest::model::Entry;

/// What a settings definition holds.
#[derive(Debug, Deserialize)]
struct Settings {
    section: String,
    /// By name, the setting's JSON schema.
    shape: Entry,
}

/// The settings of `definition` by full name, each with its JSON schema.
pub(super) fn declare(vocabulary: &Vocabulary, definition: &Value) -> Result<Entry> {
    let kind = &vocabulary.kinds.settings;
    let is_settings = kind_of(definition) == Some(kind.as_str());
    if !is_settings {
        return Ok(Entry::new());
    }
    let Settings { section, shape } = parse(kind, definition)?;
    shape
        .into_iter()
        .map(|(name, schema)| {
            let key = format!("{section}.{name}");
            let has_default = schema.get("default").is_some();
            if has_default {
                Ok((key, schema))
            } else {
                Err(Error::NoDefault(key))
            }
        })
        .collect()
}
