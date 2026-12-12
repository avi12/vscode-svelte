//! The names and closed sets of values the declarations are read by, as `TypeScript` defines them.

use serde::Deserialize;

use crate::error::{Error, Result};

/// The entrypoint kinds the declarations come from.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Kinds {
    pub(super) command: String,
    pub(super) settings: String,
    pub(super) tree_data_provider: String,
    pub(super) webview_view_provider: String,
    pub(super) view_container: String,
    pub(super) custom_editor_provider: String,
    pub(super) notebook_serializer: String,
    pub(super) typescript_plugin: String,
    pub(super) webview_panel_serializer: String,
    pub(super) uri_handler: String,
    pub(super) file_system_provider: String,
    pub(super) terminal_profile_provider: String,
}

/// Kinds and the sets of values a declaration may name.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Vocabulary {
    pub(super) kinds: Kinds,
    pub(super) menus: Vec<String>,
    pub(super) editor_priorities: Vec<String>,
    pub(super) view_visibilities: Vec<String>,
    pub(super) view_container_locations: Vec<String>,
}

/// Fails unless `value` is one of `allowed`.
pub(super) fn ensure_member(what: &'static str, allowed: &[String], value: &str) -> Result<()> {
    if allowed.iter().any(|member| member == value) {
        return Ok(());
    }
    Err(Error::Unknown {
        what,
        value: value.to_owned(),
    })
}
