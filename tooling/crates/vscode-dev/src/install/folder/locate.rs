//! Finding the installed copy of an extension.

use std::fs;
use std::path::{Path, PathBuf};

use crate::install::manifest;
use crate::support::error::{Error, Result};

/// The installed copy whose entry `is_ours`, the loader of this extension folder: the one a rename
/// in the sources left under its old id.
pub(in crate::install) fn find_by_loader(
    extensions_dir: &Path,
    main: &str,
    is_ours: impl Fn(&str) -> bool,
) -> Option<PathBuf> {
    fs::read_dir(extensions_dir)
        .ok()?
        .flatten()
        .map(|entry| entry.path())
        .find(|folder| fs::read_to_string(folder.join(main)).is_ok_and(|text| is_ours(&text)))
}

/// The installed folder: the one of this version, else the one installed version, which still is
/// the extension's after a version change in the sources.
pub(in crate::install) fn find_installed(
    identity: &manifest::Identity,
    extensions_dir: &Path,
) -> Result<PathBuf> {
    let extension = format!("{}.{}", identity.publisher, identity.name).to_lowercase();
    let id = format!("{extension}-{}", identity.version.to_lowercase());
    let prefix = format!("{extension}-");
    let names: Vec<String> = fs::read_dir(extensions_dir).map_or_else(
        |_| Vec::new(),
        |entries| {
            entries
                .flatten()
                .filter_map(|entry| entry.file_name().into_string().ok())
                .collect()
        },
    );
    let exact = names.iter().find(|name| name.to_lowercase() == id);
    let mut versions = names.iter().filter(|name| is_version_of(name, &prefix));
    let single = match (versions.next(), versions.next()) {
        (Some(only), None) => Some(only),
        _ => None,
    };
    exact
        .or(single)
        .map(|name| extensions_dir.join(name))
        .ok_or_else(|| Error::NotInstalled {
            id,
            folder: extensions_dir.to_path_buf(),
        })
}

/// Whether the installed folder `name` holds some version of the extension `prefix` begins.
fn is_version_of(name: &str, prefix: &str) -> bool {
    let lower = name.to_lowercase();
    lower.strip_prefix(prefix).is_some_and(|rest| {
        let digits = rest.bytes().take_while(u8::is_ascii_digit).count();
        digits > 0 && rest.as_bytes().get(digits) == Some(&b'.')
    })
}
