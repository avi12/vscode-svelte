//! Bundles the manifest need not name, such as a language server, which the extension reads from
//! its installed folder: copied there as soon as they are made.

use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use rayon::prelude::*;
use vscode_sources::normalize;

use crate::install::companions::{holders, HOT_FOLDER};
use crate::install::files::copy_if_different;
use crate::install::{find_installed, manifest};
use crate::support::error::{Error, Result};

/// The file, among the companions, that names the bundles the host modules run, once they differ.
/// Must match the loader.
const BUNDLES_FILE: &str = "bundles.json";

/// Copies the `files`, from the extension folder `root`, into its installed copy where they
/// differ, each in parallel; returns those that did.
pub(crate) fn place(root: &Path, extensions_dir: &Path, files: &[String]) -> Result<Vec<String>> {
    let root = normalize(root);
    let identity = manifest::identity(&manifest::read(&root)?, &root)?;
    let folder = find_installed(&identity, extensions_dir)?;
    let copied = files
        .par_iter()
        .map(|file| {
            let source = root.join(file);
            let mut is_copied = copy_if_different(&source, &folder.join(file))?;
            for target in holders(&folder, file) {
                is_copied |= copy_if_different(&source, &target)?;
            }
            Ok(is_copied.then(|| file.clone()))
        })
        .collect::<Result<Vec<_>>>()?;
    Ok(copied.into_iter().flatten().collect())
}

/// Tells the running loader of the new `files` its host modules run, so what runs them restarts.
pub(crate) fn announce(root: &Path, extensions_dir: &Path, files: &[String]) -> Result<()> {
    let root = normalize(root);
    let identity = manifest::identity(&manifest::read(&root)?, &root)?;
    let hot = find_installed(&identity, extensions_dir)?.join(HOT_FOLDER);
    let since = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_nanos());
    let text = serde_json::json!({ "at": since.to_string(), "files": files }).to_string();
    let file = hot.join(BUNDLES_FILE);
    fs::create_dir_all(&hot).map_err(Error::on("cannot create", &hot))?;
    fs::write(&file, text).map_err(Error::on("cannot write", &file))
}

#[cfg(test)]
mod tests {
    use std::fs;

    use crate::install::place;

    #[test]
    fn copies_only_what_differs_into_the_installed_folder() -> Result<(), Box<dyn std::error::Error>>
    {
        let root = tempfile::tempdir()?;
        let extensions = tempfile::tempdir()?;
        let manifest = r#"{"publisher": "me", "name": "sample", "version": "1.0.0"}"#;
        fs::write(root.path().join("package.json"), manifest)?;
        let installed = extensions.path().join("me.sample-1.0.0");
        fs::create_dir(&installed)?;
        fs::create_dir_all(root.path().join("out/servers"))?;
        fs::write(root.path().join("out/servers/lint.cjs"), "1")?;
        let files = ["out/servers/lint.cjs".to_owned()];
        assert_eq!(place(root.path(), extensions.path(), &files)?, files);
        let again = place(root.path(), extensions.path(), &files)?;
        assert_eq!(again, Vec::<String>::new());
        assert_eq!(fs::read(installed.join("out/servers/lint.cjs"))?, b"1");
        Ok(())
    }
}
