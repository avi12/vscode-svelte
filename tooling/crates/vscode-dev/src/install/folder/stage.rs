//! The folder a web extension host runs in `--web`: the source manifest without its
//! contributions, which companions in it hold, so the loader swaps them. The extension folder
//! itself stays as it is.

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::Value;
use vscode_sources::{normalize, MANIFEST_FILE};

use crate::install::manifest::contributed;
use crate::install::{companions, manifest, Install};
use crate::support::error::{Error, Result};

/// Under the extensions folder, one level down, where VS Code looks for no installed extension.
const STAGE_FOLDER: &str = "vscode-svelte-web";

/// What [`stage`] changed.
#[derive(Debug)]
pub(crate) struct Staged {
    pub(crate) folder: PathBuf,
    /// Whether the contributions differ, which the running loader swaps in.
    pub(crate) is_contributions_changed: bool,
    /// What of the manifest cannot apply live, one line each.
    pub(crate) notices: Vec<String>,
}

/// Where the extension of `identity` is staged.
pub(super) fn folder_of(extensions_directory: &Path, identity: &manifest::Identity) -> PathBuf {
    extensions_directory
        .join(STAGE_FOLDER)
        .join(format!("{}.{}", identity.publisher, identity.name))
}

/// Writes `source` as the manifest to start from, where there is none yet.
fn seed(folder: &Path, source: &manifest::Manifest) -> Result<()> {
    let file = folder.join(MANIFEST_FILE);
    if file.is_file() {
        return Ok(());
    }
    fs::create_dir_all(folder).map_err(Error::on("cannot create", folder))?;
    let text = serde_json::to_string(&Value::Object(source.clone())).map_err(Error::Encode)?;
    fs::write(&file, text).map_err(Error::on("cannot write", &file))
}

/// Brings the staged folder of the extension in `request.root` up to date.
pub(crate) fn stage(request: &Install<'_>) -> Result<Staged> {
    let root = normalize(request.root);
    let source = manifest::read(&root)?;
    let identity = manifest::identity(&source, &root)?;
    let folder = folder_of(request.extensions_directory, &identity);
    seed(&folder, &source)?;
    let (synced, (copied, contributions)) = rayon::join(
        || {
            let written = manifest::Written {
                root: &root,
                main: request.loader.main.as_str(),
                is_lazy: false,
                version_suffix: &request.companion_files.refresh_suffix,
            };
            manifest::sync(&folder, &source, written)
        },
        || {
            rayon::join(
                || contributed::sync(&folder, &root, &source),
                || companions::sync(&folder, &root, &identity, &source, request.companion_files),
            )
        },
    );
    let notices = synced?.notices;
    copied?;
    Ok(Staged {
        is_contributions_changed: contributions?,
        notices,
        folder,
    })
}
