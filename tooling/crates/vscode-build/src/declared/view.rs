//! A provider's view, and the container a view goes in.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::declared::vocabulary::{ensure_member, Vocabulary};
use crate::declared::{entry_of, kind_of, parse, PlacedList};
use crate::error::Result;

/// What a webview view says of itself in its entry.
const WEBVIEW_TYPE: &str = "webview";

/// A view as its provider declares it.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct View {
    name: String,
    container: String,
    icon: Option<String>,
    when: Option<String>,
    contextual_title: Option<String>,
    visibility: Option<String>,
}

/// A provider with the view it declares, if any.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Provider {
    view_id: String,
    view: Option<View>,
}

/// The entry of a view in its container.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ViewEntry<'a> {
    id: &'a str,
    name: &'a str,
    #[serde(rename = "type", skip_serializing_if = "Option::is_none")]
    kind: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    icon: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    when: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    contextual_title: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    visibility: Option<&'a str>,
}

/// A view container as its definition declares it.
#[derive(Debug, Deserialize, Serialize)]
struct Container {
    id: String,
    title: String,
    icon: String,
    #[serde(skip_serializing)]
    location: String,
}

/// The view a provider declares, under its container; a webview view says so.
pub(super) fn view(vocabulary: &Vocabulary, definition: &Value) -> Result<PlacedList> {
    let kinds = &vocabulary.kinds;
    let Some(kind) = kind_of(definition) else {
        return Ok(Vec::new());
    };
    let is_webview = kind == kinds.webview_view_provider;
    let is_view_provider = is_webview || kind == kinds.tree_data_provider;
    if !is_view_provider {
        return Ok(Vec::new());
    }
    let Provider { view_id, view } = parse(kind, definition)?;
    let Some(view) = view else {
        return Ok(Vec::new());
    };
    if let Some(visibility) = &view.visibility {
        ensure_member("view visibility", &vocabulary.view_visibilities, visibility)?;
    }
    let entry = entry_of(&ViewEntry {
        id: &view_id,
        name: &view.name,
        kind: is_webview.then_some(WEBVIEW_TYPE),
        icon: view.icon.as_deref(),
        when: view.when.as_deref(),
        contextual_title: view.contextual_title.as_deref(),
        visibility: view.visibility.as_deref(),
    })?;
    Ok(vec![(view.container, entry)])
}

/// The view container a definition declares, under its location.
pub(super) fn container(vocabulary: &Vocabulary, definition: &Value) -> Result<PlacedList> {
    let kind = &vocabulary.kinds.view_container;
    let is_container = kind_of(definition) == Some(kind.as_str());
    if !is_container {
        return Ok(Vec::new());
    }
    let declared: Container = parse(kind, definition)?;
    ensure_member(
        "view container location",
        &vocabulary.view_container_locations,
        &declared.location,
    )?;
    let entry = entry_of(&declared)?;
    Ok(vec![(declared.location, entry)])
}
