//! The identity the companions are named by. Their ids are the extension's publisher and name plus
//! a mark and a part, and a companion with another id is another extension to VS Code, which closes
//! what the old one held open. So the first identity an extension is installed under is written down
//! and kept: a later rename changes the extension and none of its companions.

use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::install::manifest::Identity;
use crate::support::error::{Error, Result};

/// The file beside the companions that holds the identity they are named by.
const PINNED_FILE: &str = "pinned.json";
/// What the file is written as before it takes its place, which nothing reads.
const PARTIAL_SUFFIX: &str = ".partial";

/// What the file holds.
#[derive(Serialize, Deserialize)]
struct Pinned {
    publisher: String,
    name: String,
}

impl Pinned {
    fn from_identity(identity: &Identity) -> Self {
        Self {
            publisher: identity.publisher.clone(),
            name: identity.name.clone(),
        }
    }

    fn versioned(self, version: &str) -> Identity {
        Identity {
            publisher: self.publisher,
            name: self.name,
            version: version.to_owned(),
        }
    }
}

/// The identity pinned in `hot`, if any is: a missing or unreadable file pins nothing.
fn read(hot: &Path) -> Option<Pinned> {
    let text = fs::read_to_string(hot.join(PINNED_FILE)).ok()?;
    serde_json::from_str(&text).ok()
}

/// Pins `identity`, all at once: a reader sees none of the file or the whole of it.
fn write(hot: &Path, identity: &Pinned) -> Result<()> {
    fs::create_dir_all(hot).map_err(Error::on("cannot create", hot))?;
    let mut text = serde_json::to_string_pretty(identity).map_err(Error::Encode)?;
    text.push('\n');
    let target = hot.join(PINNED_FILE);
    let partial = hot.join(format!("{PINNED_FILE}{PARTIAL_SUFFIX}"));
    fs::write(&partial, text).map_err(Error::on("cannot write", &partial))?;
    fs::rename(&partial, &target).map_err(Error::on("cannot replace", &target))
}

/// The identity the companions in `hot` are named by: the one pinned there, or else `current`,
/// which then is pinned, so the first install wins. The version is always `current`'s.
pub(super) fn resolve(hot: &Path, current: &Identity) -> Result<Identity> {
    if let Some(found) = read(hot) {
        return Ok(found.versioned(&current.version));
    }
    write(hot, &Pinned::from_identity(current))?;
    Ok(Pinned::from_identity(current).versioned(&current.version))
}

/// Pins in `to`, a copy of the extension under another id, what `from` is pinned to; with nothing
/// pinned there, the identity `earlier` it was installed under. A pin already in `to` stays.
pub(crate) fn carry(from: &Path, to: &Path, earlier: &Identity) -> Result<()> {
    if read(to).is_some() {
        return Ok(());
    }
    write(
        to,
        &read(from).unwrap_or_else(|| Pinned::from_identity(earlier)),
    )
}
