//! Writing one companion: its folder, the files it names and its manifest.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use serde::Serialize;
use serde_json::{json, Map, Value};
use xxhash_rust::xxh3::Xxh3;

use crate::install::companions::assets::{assets, copied_themes, Assets, Reach};
use crate::install::companions::links::{mentions, Links};
use crate::install::companions::split::{view_ids, Part};
use crate::install::companions::uri::uri_relative;
use crate::install::contributed::strings_in;
use crate::install::files::{copy_if_different, write_if_different};
use crate::install::manifest::{Identity, Manifest};
use crate::install::translations::{self, Translations};
use crate::support::contributions::{ContributionKind, ThemeContribution};
use crate::support::error::{Error, Result};
use crate::support::names::{key, TRANSLATION_PREFIX};
use crate::tasks::answer::IdCommands;

/// What a companion's name adds to the extension's, before the part.
pub(super) const NAME_MARK: &str = "-hot-";
/// The version of every companion: its name already tells one content from another.
const COMPANION_VERSION: &str = "0.0.1";
const ENGINE: &str = "^1.74.0";
/// The part that makes VS Code apply the color theme again, which a new color needs.
const RESTYLE_PART: &str = "restyle";
/// The scope of the color customizations that part contributes: the name of no theme.
const NO_THEME: &str = "[vscode-svelte-restyle]";
/// The flag VS Code takes on a contributed theme to watch its file.
const WATCH_FLAG: &str = "_watch";
/// The color, of no use, that makes each set of colors a customization of its own.
const RESTYLE_COLOR: &str = "vscodeSvelte";
const CONFIGURATION_DEFAULTS: &str = "configurationDefaults";
const SETTING_KINDS: [&str; 2] = ["configuration", CONFIGURATION_DEFAULTS];
const COLOR_CUSTOMIZATIONS: &str = "workbench.colorCustomizations";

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
    /// The theme files VS Code reads again once touched, after it is added.
    touch: Vec<PathBuf>,
    /// Whether it is added only after the others took effect.
    is_after_others: bool,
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
    pub(super) identity: &'a Identity,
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
    manifest: &Value,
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

/// Points each color theme at its source file and flags every theme watched; returns the theme
/// files of the folder to touch.
fn watch_themes(contributes: &mut Map<String, Value>, root: &Path, folder: &Path) -> Vec<PathBuf> {
    let touched = copied_themes(root, contributes)
        .into_iter()
        .map(|file| folder.join(file))
        .collect();
    for kind in ThemeContribution::ALL {
        let themes = contributes
            .get_mut(kind.key())
            .and_then(Value::as_array_mut);
        for theme in themes
            .into_iter()
            .flatten()
            .filter_map(Value::as_object_mut)
        {
            let is_color = kind == ThemeContribution::Themes;
            if let Some(path) = theme
                .get(key::PATH)
                .and_then(Value::as_str)
                .filter(|_| is_color)
            {
                let target = uri_relative(folder, &vscode_sources::normalize(&root.join(path)));
                theme.insert(key::PATH.into(), target.into());
            }
            theme.insert(WATCH_FLAG.into(), true.into());
        }
    }
    touched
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
    fn manifest_of(&self, part: &str, contributes: &Map<String, Value>) -> Map<String, Value> {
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
        if let Some(proposals) = self.manifest.get(key::API_PROPOSALS) {
            manifest.insert(key::API_PROPOSALS.into(), proposals.clone());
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
        manifest.insert(key::CONTRIBUTES.into(), contributes.clone().into());
        manifest
    }

    fn restricted_settings(&self) -> Option<&Value> {
        self.manifest
            .get(key::CAPABILITIES)?
            .get("untrustedWorkspaces")?
            .get("restrictedConfigurations")
    }

    /// Reads what the companion of `part` is made from.
    pub(super) fn draft(&self, part: Part) -> Result<Draft> {
        let contributes = &part.contributes;
        let mut named = assets(self.root, contributes);
        if mentions_translation(contributes) {
            let files = self.translations.get_or_init(|| translations(self.root));
            named.extend(files.iter().map(|file| (file.clone(), Reach::NewFolder)));
        }
        let content = Value::Object(self.manifest_of(&part.name, contributes));
        let (hash, read) = fingerprint(self.root, &content, &named)?;
        let mut strings = Vec::new();
        contributes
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
            own: format!("{}.{}", self.identity.publisher, self.identity.name),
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
        let kinds = contributes.keys().cloned().collect();
        let touch = watch_themes(&mut contributes, self.root, &folder);
        let name = self.name(&part, hash);
        let mut manifest = self.manifest_of(&part, &contributes);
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
            touch,
            is_after_others: false,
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
