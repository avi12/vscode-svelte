//! The sibling packages an extension depends on, such as a workspace's.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use hot_core::canonical;
use rayon::prelude::*;

use serde::Deserialize;

use crate::{candidates, is_installed, jsonc, MANIFEST_FILE};

/// The names an extension's manifest depends on.
#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Manifest {
    dependencies: BTreeMap<String, String>,
    dev_dependencies: BTreeMap<String, String>,
    peer_dependencies: BTreeMap<String, String>,
    optional_dependencies: BTreeMap<String, String>,
}

/// The real folders of the dependencies that are sources of the extension's workspace: linked
/// from outside both the extension folder `root` and every `node_modules`, and not among the
/// `covered` folders, which are watched already. Each is looked for in parallel.
pub fn workspace_folders(root: &Path, covered: &[PathBuf]) -> Vec<PathBuf> {
    let manifest: Manifest = jsonc::read(&root.join(MANIFEST_FILE));
    let names: Vec<&String> = manifest
        .dependencies
        .keys()
        .chain(manifest.dev_dependencies.keys())
        .chain(manifest.peer_dependencies.keys())
        .chain(manifest.optional_dependencies.keys())
        .collect();
    let mut folders: Vec<PathBuf> = names
        .par_iter()
        .filter_map(|name| {
            let installed = candidates(root, name).find(|candidate| candidate.exists())?;
            let folder = canonical(&installed).ok()?;
            // A link back to a folder that holds the extension is more than its sources
            let is_watched = std::iter::once(root)
                .chain(covered.iter().map(PathBuf::as_path))
                .any(|parent| folder.starts_with(parent) || parent.starts_with(&folder));
            (!is_watched && !is_installed(&folder)).then_some(folder)
        })
        .collect();
    folders.sort();
    folders.dedup();
    folders
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::io;
    use std::path::Path;
    use std::process::Command;

    use hot_core::canonical;

    use crate::workspace::workspace_folders;

    /// A junction on Windows, which needs no privilege, and a symbolic link elsewhere.
    fn link(target: &Path, link_path: &Path) -> io::Result<()> {
        let mut command = if cfg!(windows) {
            let mut command = Command::new("cmd");
            command
                .args(["/d", "/c", "mklink", "/J"])
                .arg(link_path)
                .arg(target);
            command
        } else {
            let mut command = Command::new("ln");
            command.arg("-s").arg(target).arg(link_path);
            command
        };
        let status = command.stdout(std::process::Stdio::null()).status()?;
        status
            .success()
            .then_some(())
            .ok_or_else(|| io::Error::other("no link"))
    }

    #[test]
    fn is_the_linked_siblings_not_installed_ones_or_a_holder(
    ) -> Result<(), Box<dyn std::error::Error>> {
        let base = tempfile::tempdir()?;
        let folder = canonical(base.path())?;
        let root = folder.join("extension");
        let shared = folder.join("shared");
        let modules = folder.join("node_modules");
        for target in [&root, &shared, &modules.join("installed")] {
            fs::create_dir_all(target)?;
        }
        link(&shared, &modules.join("shared"))?;
        link(&folder, &modules.join("holder"))?;
        fs::write(
            root.join("package.json"),
            r#"{ "dependencies": { "shared": "workspace:*", "installed": "1.0.0" },
                 "devDependencies": { "holder": "link:..", "absent": "1.0.0" } }"#,
        )?;
        assert_eq!(workspace_folders(&root, &[]), [shared]);
        Ok(())
    }
}
