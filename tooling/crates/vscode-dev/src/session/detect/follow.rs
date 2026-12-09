//! The changes beyond the sources the servers swap: public files, which open pages fetch again,
//! the pages' Vite config with what it imports, which their server takes by starting anew, and the
//! host modules' Vite config, whose aliases and `define` the host modules take by starting anew.
//! And vscode-svelte itself, upgraded.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use crate::support::package::{self, Package};
use crate::tasks::answer::Settings;
use crate::watching::contents::{files_under, Contents};

/// A path with `/` separators, from `base` when it is below it.
fn named(base: &Path, file: &Path) -> String {
    let relative = file.strip_prefix(base).unwrap_or(file);
    relative.to_string_lossy().replace('\\', "/")
}

/// The fingerprint of what each of `files` takes its exports from, followed into what it imports.
/// One that does not parse keeps its `previous` one: the task reports it.
fn imported(
    root: &Path,
    files: impl IntoIterator<Item = PathBuf>,
    previous: &BTreeMap<PathBuf, u64>,
) -> BTreeMap<PathBuf, u64> {
    files
        .into_iter()
        .filter(|file| file.is_file())
        .filter_map(|file| {
            let found = vscode_hot::config_fingerprint(root, &file).ok();
            let kept = found.or_else(|| previous.get(&file).copied())?;
            Some((file, kept))
        })
        .collect()
}

/// A config file's own bytes, and what it takes from the files it imports.
struct Configs {
    own: Contents,
    imported: BTreeMap<PathBuf, u64>,
}

impl Configs {
    fn new(root: &Path, files: Vec<PathBuf>) -> Self {
        Self {
            imported: imported(root, files.clone(), &BTreeMap::new()),
            own: Contents::snapshot(files),
        }
    }

    /// Takes them as they are now; returns whether one differs.
    fn is_changed(&mut self, root: &Path, files: Vec<PathBuf>) -> bool {
        let next = imported(root, files.clone(), &self.imported);
        let is_imported_change = next != self.imported;
        self.imported = next;
        !self.own.replace(files).is_empty() || is_imported_change
    }
}

/// What changed since the last look.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct Report {
    /// The changed public files, from the public folder.
    pub(crate) public_files: Vec<String>,
    /// Whether the pages' server is out of date.
    pub(crate) is_pages_settings_change: bool,
    /// Whether the host modules' Vite config differs, so the loader's options may.
    pub(crate) is_host_config_change: bool,
    /// The folder of the vscode-svelte installed since, another than before.
    pub(crate) upgraded: Option<PathBuf>,
}

pub(crate) struct Follow {
    public: Contents,
    pages_config: Configs,
    host_config: Configs,
    package: Option<Package>,
}

impl Follow {
    pub(crate) fn new(root: &Path, settings: &Settings) -> Self {
        Self {
            public: Contents::snapshot(files_under(&settings.public_folder)),
            pages_config: Configs::new(root, vec![settings.pages_config_file.clone()]),
            host_config: Configs::new(root, settings.host_config_file.iter().cloned().collect()),
            package: package::installed(root),
        }
    }

    pub(crate) fn changes(&mut self, root: &Path, settings: &Settings) -> Report {
        let public_files = self
            .public
            .replace(files_under(&settings.public_folder))
            .iter()
            .map(|file| named(&settings.public_folder, file))
            .collect();
        let host_files = settings.host_config_file.iter().cloned().collect();
        let is_host_config_change = self.host_config.is_changed(root, host_files);
        let upgraded = package::installed(root)
            .filter(|found| self.package.as_ref() != Some(found))
            .map(|found| {
                let folder = found.folder.clone();
                self.package = Some(found);
                folder
            });
        let pages_files = vec![settings.pages_config_file.clone()];
        let is_pages_settings_change = self.pages_config.is_changed(root, pages_files);
        Report {
            public_files,
            is_pages_settings_change,
            is_host_config_change,
            upgraded,
        }
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use crate::session::detect::follow::{Follow, Report};
    use crate::tasks::answer::Settings;

    #[test]
    fn names_the_folder_of_an_upgraded_vscode_svelte() -> std::io::Result<()> {
        let root = tempfile::tempdir()?;
        let folder = root.path().join("node_modules/vscode-svelte");
        fs::create_dir_all(&folder)?;
        let install = |version: &str| {
            let manifest = format!(r#"{{"version":"{version}"}}"#);
            fs::write(folder.join("package.json"), manifest)
        };
        install("0.0.1")?;
        let settings = Settings::sample(root.path(), None);
        let mut follow = Follow::new(root.path(), &settings);
        assert_eq!(follow.changes(root.path(), &settings).upgraded, None);
        install("0.0.2")?;
        let upgraded = follow.changes(root.path(), &settings).upgraded;
        assert_eq!(
            upgraded,
            Some(root.path().join("node_modules/vscode-svelte"))
        );
        assert_eq!(follow.changes(root.path(), &settings), Report::default());
        Ok(())
    }

    #[test]
    fn names_a_public_file_and_says_that_the_pages_settings_changed() -> std::io::Result<()> {
        let root = tempfile::tempdir()?;
        let settings = Settings::sample(root.path(), None);
        let mut follow = Follow::new(root.path(), &settings);
        fs::create_dir(root.path().join("public"))?;
        fs::write(root.path().join("public/logo.svg"), "<svg/>")?;
        fs::write(&settings.pages_config_file, "export default {};")?;
        let expected = Report {
            public_files: vec!["logo.svg".to_owned()],
            is_pages_settings_change: true,
            is_host_config_change: false,
            upgraded: None,
        };
        assert_eq!(follow.changes(root.path(), &settings), expected);
        assert_eq!(follow.changes(root.path(), &settings), Report::default());
        Ok(())
    }

    #[test]
    fn says_that_the_host_config_file_changed() -> std::io::Result<()> {
        let root = tempfile::tempdir()?;
        let settings = Settings::sample(root.path(), Some("vite.host.ts"));
        let mut follow = Follow::new(root.path(), &settings);
        fs::write(root.path().join("vite.host.ts"), "export default {};")?;
        assert!(follow.changes(root.path(), &settings).is_host_config_change);
        assert!(!follow.changes(root.path(), &settings).is_host_config_change);
        Ok(())
    }

    #[test]
    fn follows_what_a_config_imports() -> std::io::Result<()> {
        let root = tempfile::tempdir()?;
        let settings = Settings::sample(root.path(), Some("vite.host.ts"));
        let write = |name: &str, text: &str| fs::write(root.path().join(name), text);
        write("pages.ts", "export const flag = 1;")?;
        write("host.ts", "export const flag = 1;")?;
        let config = |from: &str| {
            format!("import {{ flag }} from \"./{from}\";\nexport default {{ flag }};")
        };
        write("vite.config.ts", &config("pages.ts"))?;
        write("vite.host.ts", &config("host.ts"))?;
        let mut follow = Follow::new(root.path(), &settings);
        write("pages.ts", "export const flag = 2;")?;
        let report = follow.changes(root.path(), &settings);
        assert!(report.is_pages_settings_change && !report.is_host_config_change);
        write("host.ts", "export const flag = 2;")?;
        let report = follow.changes(root.path(), &settings);
        assert!(report.is_host_config_change && !report.is_pages_settings_change);
        assert_eq!(follow.changes(root.path(), &settings), Report::default());
        Ok(())
    }
}
