//! What the check reads of a manifest, as types; each rule of a value is part of its type.

use std::collections::HashMap;

use serde::Deserialize;
use serde_json::{Map, Value};
use vscode_sources::OneOrMany;

use crate::support::contributions::ThemeContribution;

/// The one text `supported` takes besides a boolean.
#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Limited {
    Limited,
}

#[derive(Deserialize)]
#[serde(untagged, expecting = "`supported` must be a boolean or \"limited\"")]
pub(super) enum Supported {
    Whether(bool),
    Partly(Limited),
}

#[derive(Deserialize)]
pub(super) struct Support {
    pub(super) supported: Supported,
    pub(super) description: Option<String>,
}

#[derive(Deserialize)]
#[serde(
    untagged,
    expecting = "a boolean, or an object whose `supported` is a boolean or \"limited\""
)]
pub(super) enum VirtualSupport {
    Whether(#[expect(dead_code, reason = "only its shape is checked")] bool),
    Described(#[expect(dead_code, reason = "only its shape is checked")] Support),
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Capabilities {
    pub(super) untrusted_workspaces: Option<Support>,
    #[serde(rename = "virtualWorkspaces")]
    pub(super) virtual_workspaces: Option<VirtualSupport>,
}

/// One image, or one for each of the light, dark and high contrast themes.
#[derive(Deserialize)]
#[serde(untagged)]
pub(super) enum Image {
    One(String),
    ByTheme(Map<String, Value>),
}

#[derive(Default, Deserialize)]
pub(super) struct Media {
    pub(super) markdown: Option<String>,
    pub(super) image: Option<Image>,
}

#[derive(Default, Deserialize)]
pub(super) struct Step {
    pub(super) media: Option<Media>,
}

#[derive(Default, Deserialize)]
pub(super) struct Walkthrough {
    #[serde(default)]
    pub(super) steps: Vec<Step>,
}

/// A contribution that names a file by `path`.
#[derive(Deserialize)]
pub(super) struct FileEntry {
    pub(super) path: Option<String>,
}

/// A contribution point's entries, one or a list.
pub(super) type Entries = OneOrMany<FileEntry>;

/// The files the entries name.
pub(super) fn paths(entries: &Entries) -> impl Iterator<Item = &str> {
    entries
        .as_slice()
        .iter()
        .filter_map(|entry| entry.path.as_deref())
}

/// A view container a manifest contributes; the check only needs its id.
#[derive(Deserialize)]
pub(super) struct ContainerEntry {
    pub(super) id: String,
}

/// A view a manifest contributes; the check only needs whether VS Code lists it at first.
#[derive(Deserialize)]
pub(super) struct ViewEntry {
    #[serde(default)]
    visibility: Option<String>,
}

impl ViewEntry {
    /// Whether the view is not hidden by default, so it counts as a pane of its container.
    pub(super) fn is_listed(&self) -> bool {
        self.visibility.as_deref() != Some("hidden")
    }
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct Contributes {
    pub(super) snippets: Entries,
    pub(super) grammars: Entries,
    pub(super) themes: Entries,
    pub(super) icon_themes: Entries,
    pub(super) product_icon_themes: Entries,
    pub(super) walkthroughs: Vec<Walkthrough>,
    pub(super) views_containers: HashMap<String, Vec<ContainerEntry>>,
    pub(super) views: HashMap<String, Vec<ViewEntry>>,
}

impl Contributes {
    /// The contribution points whose entries each name a file, by name.
    pub(super) fn file_contributions(&self) -> [(&'static str, &Entries); 5] {
        [
            ("snippets", &self.snippets),
            ("grammars", &self.grammars),
            (ThemeContribution::Themes.key(), &self.themes),
            (ThemeContribution::IconThemes.key(), &self.icon_themes),
            (
                ThemeContribution::ProductIconThemes.key(),
                &self.product_icon_themes,
            ),
        ]
    }
}

/// Where the extension host that runs an extension lives, as VS Code knows it, or what the
/// manifest says instead.
#[derive(Deserialize)]
#[serde(from = "String")]
pub(super) enum ExtensionKind {
    UserInterface,
    Workspace,
    Web,
    Unknown(String),
}

impl From<String> for ExtensionKind {
    fn from(name: String) -> Self {
        match name.as_str() {
            "ui" => Self::UserInterface,
            "workspace" => Self::Workspace,
            "web" => Self::Web,
            _ => Self::Unknown(name),
        }
    }
}

/// An `enabledApiProposals` entry: a proposal's name, optionally with the version of its typings,
/// or what the manifest says instead.
#[derive(Deserialize)]
#[serde(from = "String")]
pub(super) enum Proposal {
    Named(String),
    Malformed(String),
}

impl From<String> for Proposal {
    fn from(entry: String) -> Self {
        let (name, version) = match entry.split_once('@') {
            Some((name, version)) => (name, Some(version)),
            None => (entry.as_str(), None),
        };
        let is_named = name.starts_with(|first: char| first.is_ascii_alphabetic())
            && name.bytes().all(|byte| byte.is_ascii_alphanumeric())
            && version.is_none_or(|digits| {
                !digits.is_empty() && digits.bytes().all(|byte| byte.is_ascii_digit())
            });
        if is_named {
            Self::Named(name.to_owned())
        } else {
            Self::Malformed(entry)
        }
    }
}

/// The versions of other programs that the extension runs on.
#[derive(Default, Deserialize)]
pub(super) struct SupportedEngines {
    pub(super) vscode: Option<String>,
}

/// Of the packages an extension is made with, those that are looked at.
#[derive(Default, Deserialize)]
struct Dependencies {
    #[serde(rename = "@types/node")]
    node_types: Option<String>,
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct Manifest {
    pub(super) engines: SupportedEngines,
    dependencies: Dependencies,
    dev_dependencies: Dependencies,
    pub(super) browser: Option<String>,
    pub(super) extension_kind: Vec<ExtensionKind>,
    pub(super) enabled_api_proposals: Vec<Proposal>,
    pub(super) capabilities: Capabilities,
    pub(super) contributes: Contributes,
}

impl Manifest {
    pub(super) fn wants_node_types(&self) -> bool {
        [&self.dependencies, &self.dev_dependencies]
            .iter()
            .any(|packages| packages.node_types.is_some())
    }
}
