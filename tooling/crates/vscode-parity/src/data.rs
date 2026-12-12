//! The curated mapping, which is data (`scripts/parity/map/*.json`) compiled in, and the closed
//! sets its rows choose from.

use fancy_regex::Regex;
use indexmap::IndexMap;
use serde::Deserialize;

use crate::error::{Error, Result};

const ROWS: &str = include_str!("../../../../scripts/parity/map/rows.json");
const WEB: &str = include_str!("../../../../scripts/parity/map/web.json");
const CHROME_AREAS: &str = include_str!("../../../../scripts/parity/map/chrome-areas.json");
const PROPOSED: &str = include_str!("../../../../scripts/parity/map/proposed.json");
pub(crate) const SNAPSHOT: &str =
    include_str!("../../../../scripts/parity/map/chrome-snapshot.json");

/// The namespace of what `vscode` itself holds.
pub(crate) const ROOT_NAMESPACE: &str = "vscode";

/// Standard names a row may use that TypeScript's libraries do not declare.
pub(crate) const OUTSIDE_LIBRARY: [&str; 4] = [
    "showOpenFilePicker",
    "showSaveFilePicker",
    "showDirectoryPicker",
    "Symbol.dispose",
];

/// `chrome.*` names a web standard already covers, which no row may choose.
pub(crate) const SUPERSEDED_BY_STANDARD: [(&str, &str); 2] = [
    ("notifications", "Notification"),
    ("storage.local", "localStorage"),
];

/// The precedence of a counterpart: a web standard, else `chrome.*`, else VS Code's API as it is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Tier {
    Web,
    Chrome,
    AsIs,
}

impl Tier {
    /// The order the summary lists them in.
    pub(crate) const ALL: [Self; 3] = [Self::Web, Self::Chrome, Self::AsIs];

    pub(crate) const fn label(self) -> &'static str {
        match self {
            Self::Web => "web",
            Self::Chrome => "chrome",
            Self::AsIs => "as is",
        }
    }
}

/// How VS Code answers a web area.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Counterpart {
    Vscode,
    Webview,
    Host,
    DevicePage,
    None,
}

impl Counterpart {
    pub(crate) const fn label(self) -> &'static str {
        match self {
            Self::Vscode => "VS Code API",
            Self::Webview => "native in webview",
            Self::Host => "native in extension host (Node)",
            Self::DevicePage => "native in a device page (browser)",
            Self::None => "none",
        }
    }
}

/// A member of the `vscode` module and what stands in for it.
#[derive(Debug, Clone)]
pub(crate) struct Row {
    pub(crate) tier: Tier,
    /// The counterpart: `Interface.member` or a global for `web`, `namespace.member` for `chrome`.
    pub(crate) api: Option<String>,
    /// Why a higher tier does not fit; required for `chrome`.
    pub(crate) why: Option<String>,
    /// Space separated exports that implement it, as `web.…`, `page.…` or `window.…`.
    pub(crate) has: Option<String>,
    /// The extension host already has the standard, so there is nothing to implement.
    pub(crate) is_native: bool,
}

/// A row with the namespace and name it belongs to.
#[derive(Debug, Clone)]
pub(crate) struct MappedRow {
    pub(crate) id: String,
    pub(crate) namespace: String,
    pub(crate) name: String,
    pub(crate) row: Row,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct RowGroup {
    namespace: String,
    entries: Vec<RowEntry>,
}

/// One row, or the same row for each of the space separated `names`.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct RowEntry {
    names: String,
    tier: Tier,
    api: Option<String>,
    why: Option<String>,
    has: Option<String>,
    #[serde(default, rename = "native")]
    is_native: bool,
}

/// What a global of the web is matched against: the whole name.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ExclusionData {
    reason: String,
    globals: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct AreaData {
    title: String,
    globals: String,
    counterpart: Counterpart,
    /// Space separated ids of VS Code members.
    members: Option<String>,
    has: Option<String>,
    #[serde(default, rename = "inProgress")]
    is_in_progress: bool,
    note: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct WebFile {
    exclusions: Vec<ExclusionData>,
    areas: Vec<AreaData>,
}

/// Web globals the report leaves out, with why.
#[derive(Debug)]
pub(crate) struct Exclusion {
    pub(crate) reason: String,
    pub(crate) pattern: String,
    pub(crate) globals: Regex,
}

/// A part of the platform and how VS Code answers it.
#[derive(Debug)]
pub(crate) struct Area {
    pub(crate) title: String,
    pub(crate) globals: Regex,
    pub(crate) counterpart: Counterpart,
    pub(crate) members: Option<String>,
    pub(crate) has: Option<String>,
    pub(crate) is_in_progress: bool,
    pub(crate) note: Option<String>,
}

/// What VS Code has for a `chrome.*` namespace.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChromeArea {
    pub(crate) counterpart: Counterpart,
    pub(crate) members: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ChromeAreaGroup {
    names: String,
    counterpart: Counterpart,
    members: Option<String>,
}

/// A proposed API comparable to a web or `chrome.*` API.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Proposal {
    pub(crate) name: String,
    pub(crate) near: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Proposed {
    pub(crate) version: String,
    pub(crate) proposals: Vec<Proposal>,
}

/// The `chrome.*` namespaces of an `@types/chrome` and their members.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChromeSnapshot {
    pub(crate) version: String,
    /// Each namespace's members are one space separated string, which keeps a namespace to a line.
    pub(crate) namespaces: IndexMap<String, String>,
}

/// The mapping.
#[derive(Debug)]
pub(crate) struct Mapping {
    pub(crate) rows: Vec<MappedRow>,
    pub(crate) exclusions: Vec<Exclusion>,
    pub(crate) areas: Vec<Area>,
    pub(crate) chrome_areas: IndexMap<String, ChromeArea>,
    pub(crate) proposed: Proposed,
    pub(crate) snapshot: ChromeSnapshot,
}

/// The words of a space separated list.
pub(crate) fn words(list: Option<&str>) -> impl Iterator<Item = &str> {
    list.unwrap_or_default()
        .split(' ')
        .filter(|word| !word.is_empty())
}

fn parse<'text, T: Deserialize<'text>>(name: &'static str, text: &'text str) -> Result<T> {
    serde_json::from_str(text).map_err(|source| Error::Data { name, source })
}

pub(crate) fn pattern(text: &str) -> Result<Regex> {
    Regex::new(text).map_err(|source| Error::Pattern {
        pattern: text.to_owned(),
        source: Box::new(source),
    })
}

fn id_of(namespace: &str, name: &str) -> String {
    let is_root = namespace == ROOT_NAMESPACE;
    if is_root {
        name.to_owned()
    } else {
        format!("{namespace}.{name}")
    }
}

fn expand(groups: Vec<RowGroup>) -> Vec<MappedRow> {
    groups
        .into_iter()
        .flat_map(|group| {
            let RowGroup { namespace, entries } = group;
            entries.into_iter().flat_map(move |entry| {
                let row = Row {
                    tier: entry.tier,
                    api: entry.api,
                    why: entry.why,
                    has: entry.has,
                    is_native: entry.is_native,
                };
                let names: Vec<String> =
                    entry.names.split_whitespace().map(str::to_owned).collect();
                let namespace = namespace.clone();
                names.into_iter().map(move |name| MappedRow {
                    id: id_of(&namespace, &name),
                    namespace: namespace.clone(),
                    row: row.clone(),
                    name,
                })
            })
        })
        .collect()
}

fn chrome_areas(groups: Vec<ChromeAreaGroup>) -> Result<IndexMap<String, ChromeArea>> {
    let mut areas = IndexMap::new();
    for group in groups {
        for name in group.names.split_whitespace() {
            let area = ChromeArea {
                counterpart: group.counterpart,
                members: group.members.clone(),
            };
            if areas.insert(name.to_owned(), area).is_some() {
                return Err(Error::Duplicate(name.to_owned()));
            }
        }
    }
    Ok(areas)
}

impl Mapping {
    /// Reads the mapping that is compiled in.
    pub(crate) fn load() -> Result<Self> {
        let web: WebFile = parse("web.json", WEB)?;
        let exclusions = web
            .exclusions
            .into_iter()
            .map(|data| {
                Ok(Exclusion {
                    globals: pattern(&data.globals)?,
                    pattern: data.globals,
                    reason: data.reason,
                })
            })
            .collect::<Result<_>>()?;
        let areas = web
            .areas
            .into_iter()
            .map(|data| {
                Ok(Area {
                    globals: pattern(&data.globals)?,
                    title: data.title,
                    counterpart: data.counterpart,
                    members: data.members,
                    has: data.has,
                    is_in_progress: data.is_in_progress,
                    note: data.note,
                })
            })
            .collect::<Result<_>>()?;
        Ok(Self {
            rows: expand(parse("rows.json", ROWS)?),
            exclusions,
            areas,
            chrome_areas: chrome_areas(parse("chrome-areas.json", CHROME_AREAS)?)?,
            proposed: parse("proposed.json", PROPOSED)?,
            snapshot: parse("chrome-snapshot.json", SNAPSHOT)?,
        })
    }
}
