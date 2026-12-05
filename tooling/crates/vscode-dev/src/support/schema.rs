//! Reading data as a type: what does not fit is refused with the field at fault named. A rule
//! beyond the shape belongs to a type of its own, built by `TryFrom`.

use std::path::Path;

use serde::de::DeserializeOwned;
use serde::Deserialize;

use crate::support::error::{Error, Result};

/// `value` as `Parsed`.
pub(crate) fn parse<'a, Parsed, Source>(value: Source) -> std::result::Result<Parsed, String>
where
    Parsed: Deserialize<'a>,
    Source: serde::Deserializer<'a>,
{
    serde_path_to_error::deserialize(value).map_err(|error| error.to_string())
}

/// The JSON `text` as `Parsed`.
pub(crate) fn from_json<Parsed: DeserializeOwned>(
    text: &[u8],
) -> std::result::Result<Parsed, String> {
    let mut source = serde_json::Deserializer::from_slice(text);
    let parsed = parse(&mut source)?;
    source.end().map_err(|error| error.to_string())?;
    Ok(parsed)
}

/// The JSON file `file` as `Parsed`.
pub(crate) fn read_file<Parsed: DeserializeOwned>(file: &Path) -> Result<Parsed> {
    let text = std::fs::read(file).map_err(Error::on("cannot read", file))?;
    from_json(&text).map_err(|reason| Error::invalid(file, reason))
}
