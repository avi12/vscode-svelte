//! Bundles the manifest need not name, such as a language server, which the extension reads from
//! its installed folder: copied there as soon as they are made.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use rayon::prelude::*;
use vscode_sources::normalize;

use crate::install::companions::holders;
use crate::install::files::copy_if_different;
use crate::install::folder::find_installed;
use crate::install::folder::stage::folder_of;
use crate::install::manifest;
use crate::support::error::{Error, Result};
use crate::tasks::answer::CompanionFiles;

/// The folder the running window reads the extension in `root` from: its installed copy, or in
/// `--web` its staged folder.
pub(crate) fn running_folder(
    root: &Path,
    extensions_directory: &Path,
    is_web: bool,
) -> Result<PathBuf> {
    let root = normalize(root);
    let identity = manifest::identity(&manifest::read(&root)?, &root)?;
    if is_web {
        return Ok(folder_of(extensions_directory, &identity));
    }
    find_installed(&identity, extensions_directory)
}

/// Copies the `files`, from the extension folder `root`, into `folder` where they
/// differ, each in parallel; returns those that did.
pub(crate) fn place(
    root: &Path,
    folder: &Path,
    files: &[String],
    names: &CompanionFiles,
) -> Result<Vec<String>> {
    let root = normalize(root);
    let hot = folder.join(&names.folder);
    let copied = files
        .par_iter()
        .map(|file| {
            let source = root.join(file);
            let mut is_copied = copy_if_different(&source, &folder.join(file))?;
            for target in holders(&hot, file) {
                is_copied |= copy_if_different(&source, &target)?;
            }
            Ok(is_copied.then(|| file.clone()))
        })
        .collect::<Result<Vec<_>>>()?;
    Ok(copied.into_iter().flatten().collect())
}

/// Deletes the `files`, from the extension folder `root`, there and from `folder`.
pub(crate) fn withdraw(
    root: &Path,
    folder: &Path,
    files: &[String],
    names: &CompanionFiles,
) -> Result<()> {
    let root = normalize(root);
    let hot = folder.join(&names.folder);
    for file in files {
        let copies = [root.join(file), folder.join(file)];
        for copy in copies.into_iter().chain(holders(&hot, file)) {
            if copy.is_file() {
                fs::remove_file(&copy).map_err(Error::on("cannot delete", &copy))?;
            }
        }
    }
    Ok(())
}

/// Tells the running loader, by the file `name` among the companions, of the new `files` its host
/// modules run or read, so what names them restarts.
pub(crate) fn announce(
    folder: &Path,
    files: &[String],
    names: &CompanionFiles,
    name: &str,
) -> Result<()> {
    let hot = folder.join(&names.folder);
    let since = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_nanos());
    let text = serde_json::json!({ "at": since.to_string(), "files": files }).to_string();
    let file = hot.join(name);
    fs::create_dir_all(&hot).map_err(Error::on("cannot create", &hot))?;
    fs::write(&file, text).map_err(Error::on("cannot write", &file))
}

#[cfg(test)]
mod tests {
    use std::fs;

    use crate::install::place;
    use crate::tasks::answer::CompanionFiles;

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
        let names = CompanionFiles::sample();
        assert_eq!(place(root.path(), &installed, &files, &names)?, files);
        let again = place(root.path(), &installed, &files, &names)?;
        assert_eq!(again, Vec::<String>::new());
        assert_eq!(fs::read(installed.join("out/servers/lint.cjs"))?, b"1");
        Ok(())
    }
}
