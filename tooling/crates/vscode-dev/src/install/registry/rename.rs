//! A changed name or publisher is another extension to VS Code. The dev loop makes a copy of the
//! installed one under the new id and tells every other copy of this extension folder to hand over:
//! the running loader ends its code, and adds the successor to the installed extensions. The
//! companions keep the ids they were first installed under, so neither the copy nor the hand over
//! touches them, and what they hold open stays open.

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::Value;
use vscode_sources::MANIFEST_FILE;

use crate::install::companions::carry;
use crate::install::files::write_if_different;
use crate::install::manifest::{self, Identity};
use crate::support::error::{Error, Result};
use crate::support::names::key;
use crate::tasks::answer::CompanionFiles;

/// The installed copies of this extension folder, which `is_ours` tells by their entry.
pub(in crate::install) fn copies(
    extensions_directory: &Path,
    files: &CompanionFiles,
    is_ours: impl Fn(&str) -> bool,
) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = fs::read_dir(extensions_directory)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .filter(|folder| folder.join(&files.folder).join(&files.plan).is_file())
        .filter(|folder| entry_of(folder).is_some_and(|text| is_ours(&text)))
        .collect();
    found.sort();
    found
}

/// The installed manifest's `main`.
pub(in crate::install) fn main_of(folder: &Path) -> Option<String> {
    let manifest = manifest::read(folder).ok()?;
    manifest.get(key::MAIN)?.as_str().map(str::to_owned)
}

/// What the installed copy's entry holds.
pub(in crate::install) fn entry_of(folder: &Path) -> Option<String> {
    let main = main_of(folder)?;
    fs::read_to_string(folder.join(main)).ok()
}

/// Copies `from` into `to`, but for the entry named `skipped`.
fn copy_tree(from: &Path, to: &Path, skipped: &str) -> Result<()> {
    fs::create_dir_all(to).map_err(Error::on("cannot create", to))?;
    let entries = fs::read_dir(from).map_err(Error::on("cannot read", from))?;
    for entry in entries.flatten() {
        let is_skipped = entry.file_name() == skipped;
        if is_skipped {
            continue;
        }
        let source = entry.path();
        let target = to.join(entry.file_name());
        if source.is_dir() {
            copy_tree(&source, &target, skipped)?;
        } else {
            fs::copy(&source, &target).map_err(Error::on("cannot copy", &source))?;
        }
    }
    Ok(())
}

/// Makes the copy of the installed `from` that is `identity`'s, and returns its folder.
pub(in crate::install) fn succeed(
    from: &Path,
    extensions_directory: &Path,
    identity: &Identity,
    files: &CompanionFiles,
) -> Result<PathBuf> {
    let earlier = manifest::identity(&manifest::read(from)?, from)?;
    let name = format!(
        "{}.{}-{}",
        identity.publisher, identity.name, earlier.version
    );
    let folder = extensions_directory.join(name.to_lowercase());
    copy_tree(from, &folder, &files.folder)?;
    carry(
        &from.join(&files.folder),
        &folder.join(&files.folder),
        &earlier,
    )?;
    let mut next = manifest::read(&folder)?;
    next.insert(key::PUBLISHER.into(), identity.publisher.clone().into());
    next.insert(key::NAME.into(), identity.name.clone().into());
    // The gallery's record of the old id
    next.shift_remove(key::METADATA);
    let file = folder.join(MANIFEST_FILE);
    let text = serde_json::to_string_pretty(&next).map_err(Error::Encode)?;
    fs::write(&file, text).map_err(Error::on("cannot write", &file))?;
    Ok(folder)
}

/// Tells each of `copies` that is another extension than `identity` to hand over to the one in
/// `successor`.
pub(in crate::install) fn retire(
    copies: &[PathBuf],
    successor: &Path,
    identity: &Identity,
    files: &CompanionFiles,
) -> Result<()> {
    for folder in copies.iter().filter(|folder| *folder != successor) {
        let old = manifest::identity(&manifest::read(folder)?, folder)?;
        if old.names_same_extension(identity) {
            continue;
        }
        let version = manifest::identity(&manifest::read(successor)?, successor)?.version;
        let file = folder.join(&files.folder).join(&files.plan);
        let text = fs::read_to_string(&file).map_err(Error::on("cannot read", &file))?;
        let mut plan: Value = serde_json::from_str(&text)
            .map_err(|reason| Error::invalid(&file, reason.to_string()))?;
        // The plan as it is, so the companions it lists stay: the successor lists the same ones
        let Some(fields) = plan.as_object_mut() else {
            return Err(Error::invalid(&file, "the plan is not an object"));
        };
        fields.insert(
            "successor".to_owned(),
            serde_json::json!({
                "id": format!("{}.{}", identity.publisher, identity.name),
                "version": version,
                "location": successor
            }),
        );
        write_if_different(&file, plan.to_string().as_bytes())?;
    }
    Ok(())
}
