//! The changes beyond the sources the servers swap: public files, which open pages fetch again,
//! those the pages' server takes by starting anew (its configs with what they import, the
//! tsconfig's `paths`, preprocessors' partials), and the host modules' Vite config, whose
//! aliases and `define` the host modules take by starting anew. And vscode-svelte itself,
//! upgraded.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use vscode_sources::Aliases;

use crate::support::package::{self, Package};
use crate::tasks::answer::Settings;
use crate::watching::contents::{files_under, Contents};

/// The files that shape how the pages compile, which their server reads once.
const SVELTE_CONFIGS: [&str; 5] = [
    "svelte.config.js",
    "svelte.config.ts",
    "svelte.config.mjs",
    "svelte.config.mts",
    "svelte.config.cjs",
];
/// The stylesheets only a preprocessor reads, whose partials the pages' server does not follow.
const STYLE_EXTENSIONS: [&str; 4] = ["less", "sass", "scss", "styl"];

/// A path with `/` separators, from `base` when it is below it.
fn named(base: &Path, file: &Path) -> String {
    let relative = file.strip_prefix(base).unwrap_or(file);
    relative.to_string_lossy().replace('\\', "/")
}

fn page_setting_files(root: &Path, settings: &Settings) -> Vec<PathBuf> {
    let beside_config = settings.pages_config_file.parent();
    let folders = [
        Some(root),
        Some(&settings.entrypoints_folder),
        beside_config,
    ];
    let mut files: Vec<PathBuf> = folders
        .into_iter()
        .flatten()
        .flat_map(|folder| SVELTE_CONFIGS.map(|name| folder.join(name)))
        .collect();
    files.push(settings.pages_config_file.clone());
    files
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
    page_settings: Configs,
    host_config: Configs,
    aliases: Option<Aliases>,
    package: Option<Package>,
}

impl Follow {
    pub(crate) fn new(root: &Path, settings: &Settings) -> Self {
        Self {
            public: Contents::snapshot(files_under(&settings.public_folder)),
            page_settings: Configs::new(root, page_setting_files(root, settings)),
            host_config: Configs::new(root, settings.host_config_file.iter().cloned().collect()),
            aliases: vscode_sources::chain(root).aliases,
            package: package::installed(root),
        }
    }

    pub(crate) fn changes(
        &mut self,
        root: &Path,
        settings: &Settings,
        changed: &[PathBuf],
    ) -> Report {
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
        let is_config_change = self
            .page_settings
            .is_changed(root, page_setting_files(root, settings));
        let aliases = vscode_sources::chain(root).aliases;
        let is_alias_change = aliases != self.aliases;
        self.aliases = aliases;
        let is_partial_change = changed.iter().any(|file| {
            !file.starts_with(&settings.public_folder)
                && file
                    .extension()
                    .is_some_and(|found| STYLE_EXTENSIONS.iter().any(|style| found == *style))
        });
        Report {
            public_files,
            is_pages_settings_change: is_config_change || is_alias_change || is_partial_change,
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
        assert_eq!(follow.changes(root.path(), &settings, &[]).upgraded, None);
        install("0.0.2")?;
        let upgraded = follow.changes(root.path(), &settings, &[]).upgraded;
        assert_eq!(
            upgraded,
            Some(root.path().join("node_modules/vscode-svelte"))
        );
        assert_eq!(
            follow.changes(root.path(), &settings, &[]),
            Report::default()
        );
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
        assert_eq!(follow.changes(root.path(), &settings, &[]), expected);
        assert_eq!(
            follow.changes(root.path(), &settings, &[]),
            Report::default()
        );
        Ok(())
    }

    #[test]
    fn says_that_the_host_config_file_changed() -> std::io::Result<()> {
        let root = tempfile::tempdir()?;
        let settings = Settings::sample(root.path(), Some("vite.host.ts"));
        let mut follow = Follow::new(root.path(), &settings);
        fs::write(root.path().join("vite.host.ts"), "export default {};")?;
        assert!(
            follow
                .changes(root.path(), &settings, &[])
                .is_host_config_change
        );
        assert!(
            !follow
                .changes(root.path(), &settings, &[])
                .is_host_config_change
        );
        Ok(())
    }

    #[test]
    fn follows_what_a_config_imports() -> std::io::Result<()> {
        let root = tempfile::tempdir()?;
        let settings = Settings::sample(root.path(), Some("vite.host.ts"));
        let write = |name: &str, text: &str| fs::write(root.path().join(name), text);
        write("pages.ts", "export const flag = 1;")?;
        write("host.ts", "export const flag = 1;")?;
        write("svelte.ts", "export const flag = 1;")?;
        let config = |from: &str| {
            format!("import {{ flag }} from \"./{from}\";\nexport default {{ flag }};")
        };
        write("vite.config.ts", &config("pages.ts"))?;
        write("vite.host.ts", &config("host.ts"))?;
        write("svelte.config.js", &config("svelte.ts"))?;
        let mut follow = Follow::new(root.path(), &settings);
        write("pages.ts", "export const flag = 2;")?;
        let report = follow.changes(root.path(), &settings, &[]);
        assert!(report.is_pages_settings_change && !report.is_host_config_change);
        write("host.ts", "export const flag = 2;")?;
        let report = follow.changes(root.path(), &settings, &[]);
        assert!(report.is_host_config_change && !report.is_pages_settings_change);
        write("svelte.ts", "export const flag = 2;")?;
        assert!(
            follow
                .changes(root.path(), &settings, &[])
                .is_pages_settings_change
        );
        assert_eq!(
            follow.changes(root.path(), &settings, &[]),
            Report::default()
        );
        Ok(())
    }

    #[test]
    fn the_pages_server_starts_anew_for_other_tsconfig_paths() -> std::io::Result<()> {
        let root = tempfile::tempdir()?;
        let settings = Settings::sample(root.path(), None);
        let write = |text: &str| fs::write(root.path().join("tsconfig.json"), text);
        let paths = |folder: &str, strict: bool| {
            format!(
                r#"{{ "compilerOptions": {{ "strict": {strict}, "paths": {{ "@x/*": ["./{folder}/*"] }} }} }}"#
            )
        };
        write(&paths("a", false))?;
        let mut follow = Follow::new(root.path(), &settings);
        write(&paths("a", true))?;
        assert_eq!(
            follow.changes(root.path(), &settings, &[]),
            Report::default()
        );
        write(&paths("b", true))?;
        assert!(
            follow
                .changes(root.path(), &settings, &[])
                .is_pages_settings_change
        );
        Ok(())
    }

    #[test]
    fn the_pages_server_starts_anew_for_a_preprocessors_partial() -> std::io::Result<()> {
        let root = tempfile::tempdir()?;
        let settings = Settings::sample(root.path(), None);
        let mut follow = Follow::new(root.path(), &settings);
        let partial = [root.path().join("styles/_theme.scss")];
        assert!(
            follow
                .changes(root.path(), &settings, &partial)
                .is_pages_settings_change
        );
        let public = [settings.public_folder.join("a.scss")];
        assert!(
            !follow
                .changes(root.path(), &settings, &public)
                .is_pages_settings_change
        );
        Ok(())
    }
}
