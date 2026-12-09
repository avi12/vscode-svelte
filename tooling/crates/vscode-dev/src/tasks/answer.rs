//! What the task answers.

use std::path::{Path, PathBuf};

use serde::Deserialize;
use serde_json::Value;

use crate::support::names::COMMON_JS_EXTENSION;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Answer {
    /// The configuration the task worked with.
    pub(crate) config: Value,
    pub(crate) settings: Settings,
    /// Absent when not asked for.
    pub(crate) declarations: Option<Declarations>,
    /// Absent when not asked for, or when the settings could not be read.
    pub(crate) pages: Option<Pages>,
    /// Absent when not asked for, or when it cannot be worked out, which the task reported.
    pub(crate) loader: Option<Loader>,
}

/// What writing the entrypoints' declarations into the manifest came to.
#[derive(Debug, Deserialize)]
pub(crate) struct Declarations {
    /// The files they were read from; `None` after a failure, which the task reported.
    pub(crate) inputs: Option<Vec<PathBuf>>,
}

/// The manifest's `main`: VS Code loads a `.cjs` entry as `CommonJS` whatever the package's type.
#[derive(Debug, Clone, Deserialize)]
#[serde(try_from = "String")]
pub(crate) struct CommonJsEntry(String);

impl TryFrom<String> for CommonJsEntry {
    type Error = &'static str;

    fn try_from(path: String) -> Result<Self, Self::Error> {
        let is_common_js = Path::new(&path)
            .extension()
            .is_some_and(|found| found == COMMON_JS_EXTENSION);
        is_common_js
            .then_some(Self(path))
            .ok_or("`main` in package.json must name a .cjs file")
    }
}

impl CommonJsEntry {
    /// The path as the manifest names it.
    pub(crate) fn as_str(&self) -> &str {
        &self.0
    }
}

impl AsRef<Path> for CommonJsEntry {
    fn as_ref(&self) -> &Path {
        Path::new(&self.0)
    }
}

/// The loader the installed entry starts.
#[derive(Debug, Deserialize)]
pub(crate) struct Loader {
    /// The manifest's `main`, the entry's path in the installed folder.
    pub(crate) main: CommonJsEntry,
    /// What the entry starts the loader with, and the signal hands a running one.
    pub(crate) options: Value,
}

/// The names and places to watch by, as the `TypeScript` side defines them.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Settings {
    pub(crate) config_file: PathBuf,
    pub(crate) pages_config_file: PathBuf,
    pub(crate) host_config_file: Option<PathBuf>,
    pub(crate) entrypoints_folder: PathBuf,
    pub(crate) page_entry: String,
    /// The file names a folder entrypoint's host module may have.
    pub(crate) folder_entries: Vec<String>,
    /// What a host entrypoint's file name ends with.
    pub(crate) module_extensions: Vec<String>,
    pub(crate) public_folder: PathBuf,
    pub(crate) servers: Servers,
    /// The folder beside the installed entry that holds the copied runtime.
    pub(crate) runtime_folder: String,
    /// The file beside the installed entry the running loader takes signals from.
    pub(crate) signal_file: String,
    /// The signal that hands the running loader new options.
    pub(crate) reconfigure_signal: String,
    pub(crate) replace_signal: String,
    pub(crate) companion_files: CompanionFiles,
    /// Whether the extension activates by its events, as the published one does.
    pub(crate) is_lazy_activation: bool,
}

/// The files by which the companions are followed.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CompanionFiles {
    /// The folder, in the installed extension, that holds the companions and their plan.
    pub(crate) folder: String,
    /// The list the loader follows.
    pub(crate) plan: String,
    /// Among the companions, names the bundles the host modules run, once they differ.
    pub(crate) bundles: String,
    /// Among the companions, names the files the host modules may read, once they differ.
    pub(crate) assets: String,
    /// VS Code's list of the installed extensions, whose change time dates its cache of manifests.
    pub(crate) list: String,
    /// Among the companions, written by the loader once they are listed.
    pub(crate) seeded: String,
    /// Among the companions, written again and again while a window runs the loader.
    pub(crate) active: String,
    /// What the loader appends to the version for a moment to refresh the Extensions view.
    pub(crate) refresh_suffix: String,
    /// The TypeScript proxy plugin, from vscode-svelte's folder.
    pub(crate) proxy_module: String,
    /// The commands that take the extension's id.
    pub(crate) id_commands: IdCommands,
}

/// The commands that take an extension's id, by what they ask for of it.
#[derive(Debug, Clone, Deserialize)]
pub(crate) struct IdCommands {
    pub(crate) walkthroughs: Vec<String>,
    pub(crate) settings: Vec<String>,
}

#[cfg(test)]
impl IdCommands {
    pub(crate) fn sample() -> Self {
        Self {
            walkthroughs: vec!["workbench.action.openWalkthrough".to_owned()],
            settings: vec!["workbench.action.openSettings".to_owned()],
        }
    }
}

#[cfg(test)]
impl CompanionFiles {
    pub(crate) fn sample() -> Self {
        Self {
            folder: "hot".to_owned(),
            plan: "plan".to_owned(),
            bundles: "bundles".to_owned(),
            assets: "assets".to_owned(),
            list: "list".to_owned(),
            seeded: "seeded".to_owned(),
            active: "active".to_owned(),
            refresh_suffix: "-refresh".to_owned(),
            proxy_module: "src/runtime/companions/typescript-proxy.cjs".to_owned(),
            id_commands: IdCommands::sample(),
        }
    }
}

#[cfg(test)]
impl Settings {
    /// Those of the extension in `root`, whose host modules' Vite config is `host_config_file`.
    pub(crate) fn sample(root: &Path, host_config_file: Option<&str>) -> Self {
        let server = || Server {
            name: String::new(),
            file: root.join("server"),
        };
        Self {
            config_file: root.join("vscode-svelte.config.ts"),
            pages_config_file: root.join("vite.config.ts"),
            host_config_file: host_config_file.map(|name| root.join(name)),
            entrypoints_folder: root.join("entrypoints"),
            page_entry: "main.ts".to_owned(),
            folder_entries: ["index.ts", "index.node.ts", "index.web.ts"]
                .map(str::to_owned)
                .into(),
            module_extensions: vec![".ts".to_owned()],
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
            companion_files: CompanionFiles::sample(),
            is_lazy_activation: false,
        }
    }
}

/// The programs of the host modules and pages built from Rust.
#[derive(Debug, Clone, Deserialize)]
pub(crate) struct Servers {
    pub(crate) host: Server,
    pub(crate) pages: Server,
    pub(crate) relay: Server,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct Server {
    /// Its cargo package.
    pub(crate) name: String,
    /// Where its binary is built.
    pub(crate) file: PathBuf,
}

#[derive(Debug, Deserialize)]
pub(crate) struct Pages {
    /// `None` for an extension without a page.
    pub(crate) command: Option<PagesCommand>,
}

/// How to start the pages' server.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub(crate) struct PagesCommand {
    pub(crate) program: PathBuf,
    pub(crate) arguments: Vec<String>,
    /// What the server's processes get beside this one's environment.
    #[serde(default)]
    pub(crate) env: std::collections::BTreeMap<String, String>,
    pub(crate) port: u16,
}
