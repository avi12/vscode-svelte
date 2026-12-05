//! The changes beyond the sources the servers swap: public files, which open pages fetch again,
//! those the pages' server takes by starting anew, and those `dev` cannot apply to what runs, each
//! said in one line.

use std::path::{Path, PathBuf};

use crate::support::framework;
use crate::tasks::answer::Settings;
use crate::watching::contents::{files_under, Contents};

/// The files that shape how the pages compile, which their server reads once.
const SVELTE_CONFIGS: [&str; 2] = ["svelte.config.js", "svelte.config.ts"];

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

/// What changed since the last look.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct Report {
    /// The changed public files, from the public folder.
    pub(crate) public_files: Vec<String>,
    /// Whether the pages' server is out of date.
    pub(crate) is_pages_settings_change: bool,
    /// What only a build or a new `dev` takes.
    pub(crate) pending: Vec<String>,
    /// Whether this program's own sources differ.
    pub(crate) is_own_change: bool,
}

pub(crate) struct Follow {
    public: Contents,
    page_settings: Contents,
    host_config: Contents,
    own_sources: Contents,
}

impl Follow {
    pub(crate) fn new(root: &Path, settings: &Settings) -> Self {
        Self {
            public: Contents::snapshot(files_under(&settings.public_folder)),
            page_settings: Contents::snapshot(page_setting_files(root, settings)),
            host_config: Contents::snapshot(settings.host_config_file.clone()),
            own_sources: Contents::snapshot(files_under(&framework::own_sources())),
        }
    }

    pub(crate) fn changes(&mut self, root: &Path, settings: &Settings) -> Report {
        let public_files = self
            .public
            .replace(files_under(&settings.public_folder))
            .iter()
            .map(|file| named(&settings.public_folder, file))
            .collect();
        let pending: Vec<String> = self
            .host_config
            .replace(settings.host_config_file.clone())
            .iter()
            .map(|file| {
                format!(
                    "Pending until you build: {} (dev runs no Vite plugins, aliases or define of \
                     the host modules)",
                    named(root, file)
                )
            })
            .collect();
        let own = self
            .own_sources
            .replace(files_under(&framework::own_sources()));
        let page_settings = page_setting_files(root, settings);
        Report {
            public_files,
            is_pages_settings_change: !self.page_settings.replace(page_settings).is_empty(),
            pending,
            is_own_change: !own.is_empty(),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::Path;

    use crate::session::follow::{Follow, Report};
    use crate::tasks::answer::{Server, Servers, Settings};

    fn settings(root: &Path, host_config_file: Option<&str>) -> Settings {
        let server = || Server {
            name: String::new(),
            file: root.join("server"),
        };
        Settings {
            config_file: root.join("vscode-svelte.config.ts"),
            pages_config_file: root.join("vite.config.ts"),
            host_config_file: host_config_file.map(|name| root.join(name)),
            entrypoints_folder: root.join("entrypoints"),
            page_entry: "main.ts".to_owned(),
            public_folder: root.join("public"),
            servers: Servers {
                host: server(),
                pages: server(),
                relay: server(),
            },
            runtime_folder: "runtime".to_owned(),
            signal_file: "signal".to_owned(),
            reconfigure_signal: "reconfigure".to_owned(),
            replace_signal: "replace".to_owned(),
        }
    }

    #[test]
    fn names_a_public_file_and_says_that_the_pages_settings_changed() -> std::io::Result<()> {
        let root = tempfile::tempdir()?;
        let settings = settings(root.path(), None);
        let mut follow = Follow::new(root.path(), &settings);
        fs::create_dir(root.path().join("public"))?;
        fs::write(root.path().join("public/logo.svg"), "<svg/>")?;
        fs::write(&settings.pages_config_file, "export default {};")?;
        let expected = Report {
            public_files: vec!["logo.svg".to_owned()],
            is_pages_settings_change: true,
            pending: Vec::new(),
            is_own_change: false,
        };
        assert_eq!(follow.changes(root.path(), &settings), expected);
        assert_eq!(follow.changes(root.path(), &settings), Report::default());
        Ok(())
    }

    #[test]
    fn says_that_the_host_config_file_waits_for_a_build() -> std::io::Result<()> {
        let root = tempfile::tempdir()?;
        let settings = settings(root.path(), Some("vite.host.ts"));
        let mut follow = Follow::new(root.path(), &settings);
        fs::write(root.path().join("vite.host.ts"), "export default {};")?;
        assert_eq!(
            follow.changes(root.path(), &settings).pending,
            [
                "Pending until you build: vite.host.ts (dev runs no Vite plugins, aliases or \
              define of the host modules)"
            ]
        );
        Ok(())
    }
}
