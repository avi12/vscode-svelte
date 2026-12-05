//! The entrypoints beside the host modules and the pages: each `<name>.<kind>.ts` of the
//! entrypoints folder, bundled on its own to a file of its kind. This is their one definition:
//! `build` reads it with `vscode-dev check entries`.

use std::path::{Path, PathBuf};

use serde::Serialize;

const MODULE_EXTENSION: &str = "ts";
/// Where tsserver resolves a plugin from, in the extension folder.
const PLUGINS_FOLDER: &str = "node_modules";
/// What tsserver loads of a plugin's folder.
const PLUGIN_ENTRY: &str = "index.js";

/// The file tsserver loads for the plugin `name`, from the extension folder.
pub(crate) fn plugin_entry(name: &str) -> String {
    format!("{PLUGINS_FOLDER}/{name}/{PLUGIN_ENTRY}")
}

/// What runs an entry's bundle, which its file name says.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum EntryKind {
    /// A notebook output renderer, loaded by the notebook's webview.
    Renderer,
    /// A script of the built-in Markdown preview.
    Preview,
    /// A language server, a Node process of its own.
    Server,
    /// A worker thread of the extension host.
    Worker,
    /// A TypeScript server plugin, which tsserver loads from `node_modules/<name>`.
    #[serde(rename = "tsplugin")]
    TypeScriptPlugin,
}

impl EntryKind {
    pub(crate) const ALL: [Self; 5] = [
        Self::Renderer,
        Self::Preview,
        Self::Server,
        Self::Worker,
        Self::TypeScriptPlugin,
    ];

    /// The part of the file name before `.ts`.
    const fn suffix(self) -> &'static str {
        match self {
            Self::Renderer => "renderer",
            Self::Preview => "preview",
            Self::Server => "server",
            Self::Worker => "worker",
            Self::TypeScriptPlugin => "tsplugin",
        }
    }

    /// The folder of the bundles, from the extension folder.
    pub(crate) const fn folder(self) -> &'static str {
        match self {
            Self::Renderer => "out/renderers",
            Self::Preview => "out/preview",
            Self::Server => "out/servers",
            Self::Worker => "out/workers",
            Self::TypeScriptPlugin => PLUGINS_FOLDER,
        }
    }

    /// The bundle of the entry `name`, from the extension folder.
    fn output(self, name: &str) -> String {
        let folder = self.folder();
        match self {
            Self::Renderer | Self::Preview => format!("{folder}/{name}.js"),
            Self::Server | Self::Worker => format!("{folder}/{name}.cjs"),
            Self::TypeScriptPlugin => plugin_entry(name),
        }
    }

    /// Whether the extension host's modules run the bundle, and so take a new one by starting
    /// anew; a webview of VS Code's own loads the others.
    pub(crate) const fn is_run_by_host(self) -> bool {
        matches!(self, Self::Server | Self::Worker)
    }

    /// The kind whose folder holds `output`, a path from the extension folder.
    pub(crate) fn of_output(output: &str) -> Option<Self> {
        Self::ALL
            .into_iter()
            .find(|kind| Path::new(output).starts_with(kind.folder()))
    }
}

/// One such entrypoint.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct Entry {
    pub(crate) kind: EntryKind,
    pub(crate) name: String,
    /// Its source, absolute.
    pub(crate) file: PathBuf,
    /// Its bundle, from the extension folder, with `/` separators.
    pub(crate) output: String,
}

/// The entry `file` is, when its name has a kind: `<name>.<kind>.ts` with no further dot.
fn entry(file: PathBuf) -> Option<Entry> {
    let is_module = file.extension()? == MODULE_EXTENSION;
    let (name, suffix) = file.file_stem()?.to_str()?.split_once('.')?;
    let kind = EntryKind::ALL
        .into_iter()
        .find(|kind| kind.suffix() == suffix)?;
    let is_entry = is_module && !name.is_empty() && file.is_file();
    let name = name.to_owned();
    let output = kind.output(&name);
    is_entry.then_some(Entry {
        kind,
        name,
        file,
        output,
    })
}

/// The entries of the entrypoints folder `folder`, sorted by their bundles; none without it.
pub(crate) fn discover(folder: &Path) -> Vec<Entry> {
    let files = std::fs::read_dir(folder).into_iter().flatten().flatten();
    let mut found: Vec<Entry> = files.filter_map(|file| entry(file.path())).collect();
    found.sort_by(|one, other| one.output.cmp(&other.output));
    found
}

#[cfg(test)]
mod tests {
    use std::fs;

    use crate::support::entries::{discover, EntryKind};

    #[test]
    fn a_kind_before_ts_makes_an_entry() -> std::io::Result<()> {
        let root = tempfile::tempdir()?;
        let files = [
            "chart.renderer.ts",
            "math.preview.ts",
            "lint.server.ts",
            "hash.worker.ts",
            "hints.tsplugin.ts",
            "status.ts",
            "hash.test.ts",
            "env.d.ts",
            "a.b.worker.ts",
            "notes.worker.js",
        ];
        for file in files {
            fs::write(root.path().join(file), "")?;
        }
        let found: Vec<String> = discover(root.path())
            .into_iter()
            .map(|entry| entry.output)
            .collect();
        assert_eq!(
            found,
            [
                "node_modules/hints/index.js",
                "out/preview/math.js",
                "out/renderers/chart.js",
                "out/servers/lint.cjs",
                "out/workers/hash.cjs",
            ]
        );
        assert_eq!(
            EntryKind::of_output("out/servers/lint.cjs"),
            Some(EntryKind::Server)
        );
        assert_eq!(EntryKind::of_output("out/pages/view.js"), None);
        Ok(())
    }
}
