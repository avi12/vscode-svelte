//! Writing one companion: its folder, the files it names and its manifest.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use serde::Serialize;
use serde_json::{json, Map, Value};

use crate::install::companions::assets::watch_themes;
use crate::install::companions::links::Links;
use crate::install::companions::split::{
    container_ids, view_containers, view_ids, Part, GATED_PART,
};
use crate::install::files::{copy_if_different, write_if_different};
use crate::install::manifest::translations::{self, Translations};
use crate::install::manifest::{Identity, Manifest};
use crate::support::error::{Error, Result};
use crate::support::names::key;
use crate::tasks::answer::IdCommands;

mod draft;
mod synthetic;

pub(super) use draft::{follow_commands, Draft};

/// What a companion's name adds to the extension's, before the part.
pub(super) const NAME_MARK: &str = "-hot-";
/// The version of every companion: its name already tells one content from another.
const COMPANION_VERSION: &str = "0.0.1";
const ENGINE: &str = "^1.74.0";
const CONFIGURATION_DEFAULTS: &str = "configurationDefaults";
const SETTING_KINDS: [&str; 2] = ["configuration", CONFIGURATION_DEFAULTS];
/// The top-level manifest key that makes VS Code treat an extension as built in, which keeps its
/// `enabledApiProposals` (and the contributions gated on them) with no flag and no restart. Only
/// the carrier companion of an extension that declares proposals has it, so no other companion
/// changes its name for it. The cost (`--disable-extensions` spares it) is in
/// `docs/architecture.md`.
pub(super) const IS_BUILTIN: &str = "isBuiltin";

/// One companion, as the loader reads it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Companion {
    pub(super) id: String,
    pub(super) version: &'static str,
    pub(super) location: PathBuf,
    /// The contribution points it holds, which the running extension finds it by.
    kinds: Vec<String>,
    /// The views it contributes, shown again after it is swapped.
    views: Vec<String>,
    /// The ids of the view containers it defines.
    containers: Vec<String>,
    /// The ids of the view containers its views join.
    view_containers: Vec<String>,
    /// The theme files VS Code reads again once touched, after it is added.
    touch: Vec<PathBuf>,
    /// Whether it is added only after the others took effect.
    is_after_others: bool,
    /// Whether VS Code ranks it as built in, which drops it as a window loads: the loader adds it
    /// again where the window did not load what it carries from the installed manifest.
    is_builtin: bool,
}

/// What the companions are made from.
pub(super) struct Source<'a> {
    pub(super) root: &'a Path,
    pub(super) hot: PathBuf,
    /// The identity the companions are named by: pinned to the first install, so a rename keeps it.
    pub(super) identity: &'a Identity,
    /// The extension's own identity now, which a link in the docs names it by.
    pub(super) current: &'a Identity,
    pub(super) manifest: &'a Manifest,
    /// The manifest's translation files, read once for every part that names one.
    pub(super) translations: OnceLock<Vec<PathBuf>>,
    /// The messages of those files.
    pub(super) messages: Translations,
    /// The commands whose links take the extension's id.
    pub(super) commands: &'a IdCommands,
}

/// Letters, digits and dashes, as an extension's name takes them.
pub(super) fn slug(text: &str) -> String {
    text.chars()
        .map(|next| {
            if next.is_ascii_alphanumeric() {
                next.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect()
}

/// Whether `proposals`, an `enabledApiProposals`, names any.
fn declares_proposals(proposals: &Value) -> bool {
    proposals.as_array().is_some_and(|names| !names.is_empty())
}

impl Companion {
    /// The ids of the view containers it defines.
    pub(super) fn containers(&self) -> &[String] {
        &self.containers
    }
}

impl Source<'_> {
    fn name(&self, part: &str, hash: u64) -> String {
        format!(
            "{}{NAME_MARK}{}-{hash:016x}",
            self.identity.name,
            slug(part)
        )
    }

    /// The companion's manifest without its name, which carries the hash of the rest.
    fn manifest_of(&self, part: &str, contributes: Map<String, Value>) -> Map<String, Value> {
        let title = self
            .manifest
            .get(key::DISPLAY_NAME)
            .and_then(Value::as_str)
            .and_then(|text| translations::resolve(&self.messages, text))
            .unwrap_or(&self.identity.name);
        let mut manifest = Map::new();
        manifest.insert(
            key::PUBLISHER.into(),
            self.identity.publisher.clone().into(),
        );
        manifest.insert(key::VERSION.into(), COMPANION_VERSION.into());
        let display = format!("{title} (dev: {part})");
        manifest.insert(key::DISPLAY_NAME.into(), display.into());
        manifest.insert("engines".into(), json!({ "vscode": ENGINE }));
        // Only the carrier: VS Code reads a proposal off an extension it enables it for, and a
        // companion that gates nothing gains nothing from one but a log line about its use, and a
        // name that changes with it
        let proposals = self.manifest.get(key::API_PROPOSALS);
        if let Some(proposals) = proposals.filter(|_| part == GATED_PART) {
            manifest.insert(key::API_PROPOSALS.into(), proposals.clone());
            if declares_proposals(proposals) {
                manifest.insert(IS_BUILTIN.into(), true.into());
            }
        }
        // VS Code reads the restricted settings off whoever contributes them
        let is_setting = SETTING_KINDS
            .iter()
            .any(|kind| contributes.contains_key(*kind));
        if let Some(restricted) = self.restricted_settings().filter(|_| is_setting) {
            let trust = json!({ "supported": "limited", "restrictedConfigurations": restricted });
            let capabilities = json!({ "untrustedWorkspaces": trust });
            manifest.insert(key::CAPABILITIES.into(), capabilities);
        }
        manifest.insert(key::CONTRIBUTES.into(), contributes.into());
        manifest
    }

    fn restricted_settings(&self) -> Option<&Value> {
        self.manifest
            .get(key::CAPABILITIES)?
            .get("untrustedWorkspaces")?
            .get("restrictedConfigurations")
    }

    /// Writes the companion of `part`, which links to nothing, where it differs.
    pub(super) fn write(&self, part: Part) -> Result<Companion> {
        let links = self.links(&[]);
        self.write_draft(self.draft(part)?, &links)
    }

    /// Writes the companion of `draft` where it differs, and returns how the plan names it.
    pub(super) fn write_draft(&self, draft: Draft, links: &Links<'_>) -> Result<Companion> {
        let hash = draft.dated(&links.sources);
        let Draft {
            part: Part {
                name: part,
                mut contributes,
            },
            named,
            read,
            ..
        } = draft;
        let folder = self.hot.join(format!("{}-{hash:016x}", slug(&part)));
        for file in named.keys() {
            let target = folder.join(file);
            match read.get(file) {
                Some(bytes) => match std::str::from_utf8(bytes) {
                    Ok(text) => write_if_different(&target, links.text(text).as_bytes())?,
                    Err(_) => write_if_different(&target, bytes)?,
                },
                None => copy_if_different(&self.root.join(file), &target)?,
            };
        }
        contributes
            .values_mut()
            .for_each(|value| links.value(value));
        let views = view_ids(&contributes);
        let containers = container_ids(&contributes);
        let view_containers = view_containers(&contributes);
        let kinds = contributes.keys().cloned().collect();
        let touch = watch_themes(&mut contributes, self.root, &folder);
        let name = self.name(&part, hash);
        let mut manifest = self.manifest_of(&part, contributes);
        let is_builtin = manifest.contains_key(IS_BUILTIN);
        manifest.insert(key::NAME.into(), name.clone().into());
        let mut text = serde_json::to_string_pretty(&manifest).map_err(Error::Encode)?;
        text.push('\n');
        write_if_different(&folder.join(vscode_sources::MANIFEST_FILE), text.as_bytes())?;
        Ok(Companion {
            id: format!("{}.{name}", self.identity.publisher),
            version: COMPANION_VERSION,
            location: folder,
            kinds,
            views,
            containers,
            view_containers,
            touch,
            is_after_others: false,
            is_builtin,
        })
    }
}
