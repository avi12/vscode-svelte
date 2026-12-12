//! Editors, notebooks, `TypeScript` server plugins, and the activation events VS Code makes none
//! for.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::declared::vocabulary::{ensure_member, Vocabulary};
use crate::declared::{entry_of, kind_of, parse};
use crate::error::{Error, Result};
use crate::manifest::model::Entry;

/// What a custom editor or a notebook type says of itself.
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Editor {
    display_name: String,
    selector: Vec<Selector>,
    #[serde(skip_serializing_if = "Option::is_none")]
    priority: Option<String>,
}

/// The files an editor opens.
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Selector {
    filename_pattern: String,
}

/// A custom editor provider.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CustomEditor {
    view_type: String,
    editor: Option<Editor>,
}

/// A notebook serializer.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Notebook {
    notebook_type: String,
    notebook: Option<Editor>,
}

/// An editor's entry under the name of its type.
#[derive(Debug, Serialize)]
struct Named<'a> {
    #[serde(rename = "viewType", skip_serializing_if = "Option::is_none")]
    view_type: Option<&'a str>,
    #[serde(rename = "type", skip_serializing_if = "Option::is_none")]
    notebook_type: Option<&'a str>,
    #[serde(flatten)]
    editor: &'a Editor,
}

/// A `TypeScript` server plugin; the build adds the entry file's name.
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Plugin {
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    languages: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    enable_for_workspace_type_script_versions: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    config_namespace: Option<String>,
}

fn editor_entry(
    vocabulary: &Vocabulary,
    name: (Option<&str>, Option<&str>),
    editor: &Editor,
) -> Result<Entry> {
    if let Some(priority) = &editor.priority {
        ensure_member("editor priority", &vocabulary.editor_priorities, priority)?;
    }
    entry_of(&Named {
        view_type: name.0,
        notebook_type: name.1,
        editor,
    })
}

/// The contributions of the custom editors among `definitions`.
pub(super) fn custom_editors(vocabulary: &Vocabulary, definitions: &[Value]) -> Result<Vec<Entry>> {
    let kind = &vocabulary.kinds.custom_editor_provider;
    let mut entries = Vec::new();
    for definition in definitions
        .iter()
        .filter(|each| kind_of(each) == Some(kind))
    {
        let CustomEditor { view_type, editor } = parse(kind, definition)?;
        if let Some(editor) = editor {
            entries.push(editor_entry(vocabulary, (Some(&view_type), None), &editor)?);
        }
    }
    Ok(entries)
}

/// The contributions of the notebook serializers among `definitions`.
pub(super) fn notebooks(vocabulary: &Vocabulary, definitions: &[Value]) -> Result<Vec<Entry>> {
    let kind = &vocabulary.kinds.notebook_serializer;
    let mut entries = Vec::new();
    for definition in definitions
        .iter()
        .filter(|each| kind_of(each) == Some(kind))
    {
        let Notebook {
            notebook_type,
            notebook,
        } = parse(kind, definition)?;
        if let Some(notebook) = notebook {
            entries.push(editor_entry(
                vocabulary,
                (None, Some(&notebook_type)),
                &notebook,
            )?);
        }
    }
    Ok(entries)
}

/// The contribution of a `TypeScript` server plugin's definition.
pub(super) fn plugin(vocabulary: &Vocabulary, definition: &Value) -> Result<Option<Entry>> {
    let kind = &vocabulary.kinds.typescript_plugin;
    let is_plugin = kind_of(definition) == Some(kind.as_str());
    if !is_plugin {
        return Ok(None);
    }
    let declared: Plugin = parse(kind, definition)?;
    entry_of(&declared).map(Some)
}

/// The activation event of what VS Code does not generate one for: the event, and the field of the
/// definition it names.
fn activations(vocabulary: &Vocabulary) -> [(&str, &'static str, Option<&'static str>); 4] {
    let kinds = &vocabulary.kinds;
    [
        (
            &kinds.webview_panel_serializer,
            "onWebviewPanel",
            Some("viewType"),
        ),
        (&kinds.uri_handler, "onUri", None),
        (&kinds.file_system_provider, "onFileSystem", Some("scheme")),
        (
            &kinds.terminal_profile_provider,
            "onTerminalProfile",
            Some("id"),
        ),
    ]
}

/// The activation events of `definition`.
pub(super) fn activation(vocabulary: &Vocabulary, definition: &Value) -> Result<Option<String>> {
    let Some(kind) = kind_of(definition) else {
        return Ok(None);
    };
    let Some((_, event, field)) = activations(vocabulary)
        .into_iter()
        .find(|(each, ..)| *each == kind)
    else {
        return Ok(None);
    };
    let Some(field) = field else {
        return Ok(Some(event.to_owned()));
    };
    match definition.get(field).and_then(Value::as_str) {
        Some(name) => Ok(Some(format!("{event}:{name}"))),
        None => Err(Error::Definition {
            kind: kind.to_owned(),
            reason: format!("missing string `{field}`"),
        }),
    }
}
