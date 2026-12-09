//! Writing one companion: its folder, the files it names and its manifest.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use serde::Serialize;
use serde_json::{json, Map, Value};
use xxhash_rust::xxh3::Xxh3;

use crate::install::companions::assets::{assets, watch_themes, Assets, Reach};
use crate::install::companions::links::{mentions, Links};
use crate::install::companions::split::{
    container_ids, view_containers, view_ids, Part, GATED_PART,
};
use crate::install::contributed::strings_in;
use crate::install::files::{copy_if_different, write_if_different};
use crate::install::manifest::{Identity, Manifest};
use crate::install::translations::{self, Translations};
use crate::support::contributions::ContributionKind;
use crate::support::error::{Error, Result};
use crate::support::names::{key, TRANSLATION_PREFIX};
use crate::tasks::answer::IdCommands;

/// What a companion's name adds to the extension's, before the part.
pub(super) const NAME_MARK: &str = "-hot-";
/// The version of every companion: its name already tells one content from another.
const COMPANION_VERSION: &str = "0.0.1";
const ENGINE: &str = "^1.74.0";
/// What the name of a view container's keepalive part begins with.
const KEEPALIVE_PART: &str = "keepalive-";
/// What the id of a keepalive's view begins with.
const KEEPALIVE_VIEW: &str = "vscodeSvelte.keepAlive";
/// The part that makes VS Code apply the color theme again, which a new color needs.
const RESTYLE_PART: &str = "restyle";
/// The scope of the color customizations that part contributes: the name of no theme.
const NO_THEME: &str = "[vscode-svelte-restyle]";
/// The color, of no use, that makes each set of colors a customization of its own.
const RESTYLE_COLOR: &str = "vscodeSvelte";
const CONFIGURATION_DEFAULTS: &str = "configurationDefaults";
const SETTING_KINDS: [&str; 2] = ["configuration", CONFIGURATION_DEFAULTS];
const COLOR_CUSTOMIZATIONS: &str = "workbench.colorCustomizations";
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

/// A companion as its sources have it, before its links name the companions they ask for: what
/// those ids are made of, so that no id depends on another.
pub(super) struct Draft {
    part: Part,
    named: Assets,
    /// The files read to make the hash.
    read: BTreeMap<PathBuf, Vec<u8>>,
    /// The hash of what the sources hold.
    hash: u64,
    /// Whether a text of it links to what takes the extension's id.
    is_linking: bool,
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

impl Draft {
    /// The hash in its name: one that links changes with what it links to, `targets` being the
    /// hashes of those.
    fn dated(&self, targets: &[u64]) -> u64 {
        if !self.is_linking {
            return self.hash;
        }
        let mut hasher = Xxh3::new();
        hasher.update(&self.hash.to_le_bytes());
        for target in targets {
            hasher.update(&target.to_le_bytes());
        }
        hasher.digest()
    }
}

/// Dates the menus by the commands too: VS Code copies a command into its menu items as it
/// registers them, so they show a new title only when they are registered again.
pub(super) fn follow_commands(drafts: &mut [Draft]) {
    let holds =
        |draft: &Draft, kind: ContributionKind| draft.part.contributes.contains_key(kind.key());
    let Some(commands) = drafts
        .iter()
        .find(|draft| holds(draft, ContributionKind::Commands))
        .map(|draft| draft.hash)
    else {
        return;
    };
    for menus in drafts
        .iter_mut()
        .filter(|draft| holds(draft, ContributionKind::Menus))
    {
        let mut hasher = Xxh3::new();
        hasher.update(&menus.hash.to_le_bytes());
        hasher.update(&commands.to_le_bytes());
        menus.hash = hasher.digest();
    }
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

/// The translation files of the manifest's texts.
fn translations(root: &Path) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = fs::read_dir(root)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.file_name())
        .filter(|name| {
            name.to_str()
                .is_some_and(|name| name.starts_with(TRANSLATION_PREFIX))
        })
        .map(PathBuf::from)
        .collect();
    found.sort();
    found
}

/// A hash of what only another folder brings to VS Code, with the bytes it read to make it, so
/// the copy reads none of them again.
fn fingerprint(
    root: &Path,
    manifest: &Map<String, Value>,
    named: &Assets,
) -> Result<(u64, BTreeMap<PathBuf, Vec<u8>>)> {
    let mut hasher = Xxh3::new();
    hasher.update(&serde_json::to_vec(manifest).map_err(Error::Encode)?);
    let mut read = BTreeMap::new();
    for (file, reach) in named {
        if *reach == Reach::NewFolder {
            let path = root.join(file);
            let bytes = fs::read(&path).map_err(Error::on("cannot read", &path))?;
            hasher.update(file.as_os_str().as_encoded_bytes());
            hasher.update(&bytes);
            read.insert(file.clone(), bytes);
        }
    }
    Ok((hasher.digest(), read))
}

/// Whether `proposals`, an `enabledApiProposals`, names any.
fn declares_proposals(proposals: &Value) -> bool {
    proposals.as_array().is_some_and(|names| !names.is_empty())
}

/// Whether any key or string in `contributes` holds a `%`, as a `%key%` to translate does.
fn mentions_translation(contributes: &Map<String, Value>) -> bool {
    let mut pending: Vec<&Value> = Vec::new();
    let mut entries = Some(contributes);
    loop {
        if let Some(map) = entries.take() {
            if map.keys().any(|key| key.contains('%')) {
                return true;
            }
            pending.extend(map.values());
        }
        let Some(next) = pending.pop() else {
            return false;
        };
        match next {
            Value::String(text) if text.contains('%') => return true,
            Value::Array(items) => pending.extend(items),
            Value::Object(map) => entries = Some(map),
            _ => {}
        }
    }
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

    /// Reads what the companion of `part` is made from.
    pub(super) fn draft(&self, mut part: Part) -> Result<Draft> {
        let mut named = assets(self.root, &part.contributes);
        if mentions_translation(&part.contributes) {
            let files = self.translations.get_or_init(|| translations(self.root));
            named.extend(files.iter().map(|file| (file.clone(), Reach::NewFolder)));
        }
        // The contributions are moved into the manifest that is hashed, and back
        let mut content = self.manifest_of(&part.name, std::mem::take(&mut part.contributes));
        // What the part contributes names it: not the title the Extensions view shows
        content.remove(key::DISPLAY_NAME);
        let fingerprinted = fingerprint(self.root, &content, &named);
        if let Some(Value::Object(contributes)) = content.remove(key::CONTRIBUTES) {
            part.contributes = contributes;
        }
        let (hash, read) = fingerprinted?;
        let mut strings = Vec::new();
        part.contributes
            .values()
            .for_each(|value| strings_in(value, &mut strings));
        let texts = read
            .values()
            .filter_map(|bytes| std::str::from_utf8(bytes).ok());
        let is_linking = strings
            .into_iter()
            .chain(texts)
            .any(|text| mentions(self.commands, text));
        Ok(Draft {
            part,
            named,
            read,
            hash,
            is_linking,
        })
    }

    /// What the links of `drafts` are rewritten with: the id each companion they ask for gets.
    pub(super) fn links(&self, drafts: &[Draft]) -> Links<'_> {
        let holder = |kind: ContributionKind| {
            drafts
                .iter()
                .find(|draft| draft.part.contributes.contains_key(kind.key()))
        };
        let targets = [
            holder(ContributionKind::Walkthroughs),
            holder(ContributionKind::Configuration),
        ];
        let sources: Vec<u64> = targets.iter().flatten().map(|draft| draft.hash).collect();
        let [walkthroughs, settings] = targets.map(|target| {
            target.map(|draft| {
                let name = self.name(&draft.part.name, draft.dated(&sources));
                format!("{}.{name}", self.identity.publisher)
            })
        });
        Links {
            commands: self.commands,
            sources,
            own: format!("{}.{}", self.current.publisher, self.current.name),
            walkthroughs,
            settings,
        }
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

    /// The companion that keeps `container` from being empty while its last view is swapped: VS
    /// Code closes a container with no view, and a view cannot be added while its old one is
    /// still there. The loader adds it for that moment only.
    pub(super) fn keepalive(&self, container: &str) -> Result<Companion> {
        let view = json!({ "id": format!("{KEEPALIVE_VIEW}.{container}"), "name": "Updating" });
        let mut places = Map::new();
        places.insert(container.to_owned(), Value::Array(vec![view]));
        let mut contributes = Map::new();
        contributes.insert(
            ContributionKind::Views.key().to_owned(),
            Value::Object(places),
        );
        self.write(Part {
            name: format!("{KEEPALIVE_PART}{container}"),
            contributes,
        })
    }

    /// The part that has VS Code apply the color theme again, new for each set of colors.
    pub(super) fn restyle(&self, colors: &Companion) -> Result<Companion> {
        let revision = colors.id.clone();
        let mut contributes = Map::new();
        contributes.insert(
            CONFIGURATION_DEFAULTS.into(),
            json!({ COLOR_CUSTOMIZATIONS: { NO_THEME: { RESTYLE_COLOR: revision } } }),
        );
        let part = Part {
            name: RESTYLE_PART.to_owned(),
            contributes,
        };
        let companion = self.write(part)?;
        Ok(Companion {
            is_after_others: true,
            ..companion
        })
    }
}
