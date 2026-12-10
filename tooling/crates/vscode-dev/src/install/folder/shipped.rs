//! The files the extension may read from its own folder, such as an icon, a template or a wasm
//! module, whether or not the manifest names them: mirrored into the folder the window reads.

use std::fs;
use std::path::Path;

use rayon::prelude::*;
use serde_json::Value;
use vscode_sources::{normalize, MANIFEST_FILE};

use crate::install::files::copy_if_different;
use crate::install::folder::packaged::Packaged;
use crate::install::manifest;
use crate::install::manifest::contributed::is_manifest_translation;
use crate::support::error::{Error, Result};

/// The folders mirrored whole, besides the public folder. Elsewhere a file is mirrored when the
/// package holds it, or the running folder holds it or its folder, as the installed VSIX shipped it.
const ASSET_FOLDERS: [&str; 5] = ["assets", "icons", "media", "resources", "templates"];
/// What outside those folders is code, which the servers and bundlers take, and never a copy: it
/// could overwrite the loader's entry.
const CODE_EXTENSIONS: [&str; 9] = [
    "cjs", "js", "jsx", "map", "mjs", "mts", "svelte", "ts", "tsx",
];
const MANIFEST_ICON: &str = "icon";

/// Where the files are mirrored from and to.
#[derive(Debug)]
pub(crate) struct Shipped<'a> {
    /// The extension folder.
    pub(crate) root: &'a Path,
    /// The folder the running window reads the extension from.
    pub(crate) folder: &'a Path,
    pub(crate) public_folder: &'a Path,
    pub(crate) entrypoints_folder: &'a Path,
}

impl Shipped<'_> {
    /// Whether the file at `relative` is one to mirror.
    fn is_mirrored(&self, packaged: &Packaged, relative: &Path) -> bool {
        let Some(name) = relative.file_name().and_then(|name| name.to_str()) else {
            return false;
        };
        let is_manifests = relative == Path::new(MANIFEST_FILE) || is_manifest_translation(name);
        if is_manifests {
            return false;
        }
        let file = self.root.join(relative);
        if file.starts_with(self.entrypoints_folder) {
            return false;
        }
        let is_asset = file.starts_with(self.public_folder)
            || ASSET_FOLDERS
                .iter()
                .any(|folder| relative.starts_with(folder));
        if is_asset {
            return true;
        }
        let is_code = relative
            .extension()
            .is_some_and(|found| CODE_EXTENSIONS.iter().any(|code| found == *code));
        let is_hidden = relative
            .components()
            .any(|part| part.as_os_str().to_string_lossy().starts_with('.'));
        let is_never_shipped = is_code || is_hidden;
        if is_never_shipped {
            return false;
        }
        let is_in_shipped_folder = relative
            .parent()
            .filter(|parent| !parent.as_os_str().is_empty())
            .is_some_and(|parent| self.folder.join(parent).is_dir());
        is_in_shipped_folder || self.folder.join(relative).is_file() || packaged.holds(relative)
    }

    /// Removes the folders above `relative` that the sources no longer have and that are empty.
    fn prune(&self, relative: &Path) {
        for parent in relative.ancestors().skip(1) {
            let is_gone = !parent.as_os_str().is_empty() && !self.root.join(parent).exists();
            let is_pruned = is_gone && fs::remove_dir(self.folder.join(parent)).is_ok();
            if !is_pruned {
                return;
            }
        }
    }

    /// Takes the file at `relative` as the sources have it; returns whether the copy differed.
    fn take(&self, relative: &Path) -> Result<bool> {
        let source = self.root.join(relative);
        let target = self.folder.join(relative);
        if source.is_file() {
            return copy_if_different(&source, &target);
        }
        if !target.is_file() {
            return Ok(false);
        }
        fs::remove_file(&target).map_err(Error::on("cannot remove", &target))?;
        self.prune(relative);
        Ok(true)
    }

    /// Copies or removes each of `files`, absolute paths that were added, changed or removed, in
    /// the running folder; returns the names, from the extension folder, of those that differed.
    pub(crate) fn mirror(&self, files: &[impl AsRef<Path>]) -> Result<Vec<String>> {
        let root = normalize(self.root);
        // The manifest's own icon takes a window reload, which the manifest's sync says
        // While it does not parse, no file is known to be the icon
        let manifest = manifest::read(&root).ok();
        let icon = manifest
            .as_ref()
            .and_then(|found| found.get(MANIFEST_ICON))
            .and_then(Value::as_str)
            .map(|icon| normalize(&root.join(icon)));
        let packaged = Packaged::read(&root);
        let relatives: Vec<&Path> = files
            .iter()
            .map(|file| -> &Path { file.as_ref() })
            .filter(|file| Some(*file) != icon.as_deref())
            .filter_map(|file| file.strip_prefix(self.root).ok())
            .filter(|relative| self.is_mirrored(&packaged, relative))
            .collect();
        let taken = relatives
            .par_iter()
            .map(|relative| {
                let differed = self.take(relative)?;
                Ok(differed.then(|| relative.to_string_lossy().replace('\\', "/")))
            })
            .collect::<Result<Vec<_>>>()?;
        Ok(taken.into_iter().flatten().collect())
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::Path;

    use crate::install::Shipped;

    fn write(folder: &Path, relative: &str, text: &str) -> std::io::Result<()> {
        let file = folder.join(relative);
        if let Some(parent) = file.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(file, text)
    }

    #[test]
    fn mirrors_adds_changes_renames_and_deletes() -> Result<(), Box<dyn std::error::Error>> {
        let root = tempfile::tempdir()?;
        let folder = tempfile::tempdir()?;
        write(
            root.path(),
            "package.json",
            r#"{"icon": "public/logo.png"}"#,
        )?;
        write(root.path(), ".vscodeignore", "lib/\nnotes.txt\n")?;
        write(folder.path(), "package.json", "{}")?;
        // The VSIX shipped `views/`, and a wasm module at the root
        write(folder.path(), "views/list.html", "old")?;
        write(folder.path(), "grammar.wasm", "old")?;
        write(folder.path(), "out/extension.js", "loader")?;
        let sources = [
            "public/icon.svg",
            "public/logo.png",
            "public/worker.js",
            "assets/deep/a.txt",
            "views/list.html",
            "views/new.html",
            "grammar.wasm",
            "out/extension.js",
            "entrypoints/main/logo.svg",
            "lib/data.json",
            "notes.txt",
        ];
        for name in sources {
            write(root.path(), name, "new")?;
        }
        let (public, entrypoints) = (root.path().join("public"), root.path().join("entrypoints"));
        let shipped = Shipped {
            root: root.path(),
            folder: folder.path(),
            public_folder: &public,
            entrypoints_folder: &entrypoints,
        };
        let files = sources.map(|name| root.path().join(name));
        let expected = [
            "public/icon.svg",
            "public/worker.js",
            "assets/deep/a.txt",
            "views/list.html",
            "views/new.html",
            "grammar.wasm",
        ];
        assert_eq!(shipped.mirror(&files)?, expected);
        assert_eq!(shipped.mirror(&files)?, Vec::<String>::new());
        assert_eq!(fs::read(folder.path().join("out/extension.js"))?, b"loader");

        fs::rename(
            root.path().join("assets/deep"),
            root.path().join("assets/flat"),
        )?;
        fs::remove_file(root.path().join("grammar.wasm"))?;
        let renamed = ["assets/deep/a.txt", "assets/flat/a.txt", "grammar.wasm"];
        let files = renamed.map(|name| root.path().join(name));
        assert_eq!(shipped.mirror(&files)?, renamed);
        assert!(!folder.path().join("assets/deep").exists());
        assert!(folder.path().join("assets/flat/a.txt").is_file());
        assert!(!folder.path().join("grammar.wasm").exists());
        Ok(())
    }

    #[test]
    fn mirrors_a_new_file_vsce_would_package_wherever_it_is(
    ) -> Result<(), Box<dyn std::error::Error>> {
        let root = tempfile::tempdir()?;
        let folder = tempfile::tempdir()?;
        write(root.path(), "package.json", "{}")?;
        write(
            root.path(),
            ".vscodeignore",
            "secret/\n*.log\n!keep.log\n# note\n",
        )?;
        let sources = [
            "data/new.json",
            "root.wasm",
            "keep.log",
            "secret/key.json",
            "debug.log",
            "old.vsix",
            "src/code.ts",
            ".env",
        ];
        for name in sources {
            write(root.path(), name, "new")?;
        }
        let (public, entrypoints) = (root.path().join("public"), root.path().join("entrypoints"));
        let shipped = Shipped {
            root: root.path(),
            folder: folder.path(),
            public_folder: &public,
            entrypoints_folder: &entrypoints,
        };
        let files = sources.map(|name| root.path().join(name));
        let expected = ["data/new.json", "root.wasm", "keep.log"];
        assert_eq!(shipped.mirror(&files)?, expected);
        Ok(())
    }

    #[test]
    fn mirrors_while_the_manifest_does_not_parse() -> Result<(), Box<dyn std::error::Error>> {
        let root = tempfile::tempdir()?;
        let folder = tempfile::tempdir()?;
        write(root.path(), "package.json", "{ \"name\": ")?;
        write(root.path(), "assets/a.txt", "new")?;
        let (public, entrypoints) = (root.path().join("public"), root.path().join("entrypoints"));
        let shipped = Shipped {
            root: root.path(),
            folder: folder.path(),
            public_folder: &public,
            entrypoints_folder: &entrypoints,
        };
        let files = [root.path().join("assets/a.txt")];
        assert_eq!(shipped.mirror(&files)?, ["assets/a.txt"]);
        Ok(())
    }
}
