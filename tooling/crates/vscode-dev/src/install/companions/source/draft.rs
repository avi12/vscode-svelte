//! A companion read from its sources, before it is written: what its id is made of, and what its
//! links are rewritten with.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{Map, Value};
use xxhash_rust::xxh3::Xxh3;

use crate::install::companions::assets::{assets, Assets, Reach};
use crate::install::companions::links::{mentions, Links};
use crate::install::companions::source::Source;
use crate::install::companions::split::Part;
use crate::install::manifest::contributed::strings_in;
use crate::support::contributions::ContributionKind;
use crate::support::error::{Error, Result};
use crate::support::names::{key, TRANSLATION_PREFIX};

/// A companion as its sources have it, before its links name the companions they ask for: what
/// those ids are made of, so that no id depends on another.
pub(in crate::install::companions) struct Draft {
    pub(super) part: Part,
    pub(super) named: Assets,
    /// The files read to make the hash.
    pub(super) read: BTreeMap<PathBuf, Vec<u8>>,
    /// The hash of what the sources hold.
    pub(super) hash: u64,
    /// Whether a text of it links to what takes the extension's id.
    is_linking: bool,
}

impl Draft {
    /// The hash in its name: one that links changes with what it links to, `targets` being the
    /// hashes of those.
    pub(super) fn dated(&self, targets: &[u64]) -> u64 {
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
pub(in crate::install::companions) fn follow_commands(drafts: &mut [Draft]) {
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
        let is_read = *reach == Reach::NewFolder;
        if is_read {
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

impl Source<'_> {
    /// Reads what the companion of `part` is made from.
    pub(in crate::install::companions) fn draft(&self, mut part: Part) -> Result<Draft> {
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
    pub(in crate::install::companions) fn links(&self, drafts: &[Draft]) -> Links<'_> {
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
}
