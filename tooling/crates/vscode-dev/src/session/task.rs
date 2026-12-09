//! What the loop asks of the dev task, and what it takes of the answer.

use std::path::{Path, PathBuf};

use serde_json::Value;

use crate::command::Options;
use crate::session::deliver::sync::{self, Sync};
use crate::session::Session;
use crate::support::error::Result;
use crate::support::framework;
use crate::tasks::answer::{Answer, Settings};
use crate::tasks::{self, PageImports, Request};
use crate::watching::contents::is_ignored;

/// The folders of vscode-svelte's own sources.
const OWN_SOURCE_FOLDERS: [&str; 2] = ["src", "scripts"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum PagesStart {
    Always,
    IfDifferent,
}

/// What the next task is asked.
#[derive(Debug, Clone, Copy, Default)]
pub(super) struct Ask {
    pub(super) is_config_read: bool,
    pub(super) is_declarations_wanted: bool,
    /// Whether to say how the pages' server runs, and whether to start it even if as before.
    pub(super) pages: Option<PagesStart>,
    pub(super) sync: Option<Sync>,
}

pub(super) fn ask_task(
    options: &Options,
    config: Option<&Value>,
    ask: Ask,
    page_imports: PageImports,
) -> Result<Answer> {
    tasks::run(&Request {
        root: &options.root,
        config,
        is_declarations_wanted: ask.is_declarations_wanted,
        is_pages_wanted: ask.pages.is_some(),
        page_imports,
        is_loader_wanted: ask.sync.is_some(),
    })
}

/// The folders of sources outside the extension: its workspace's packages, where its `paths` lead,
/// and those of the other `inputs` of what it bundles. Never one that holds the extension, whose
/// whole tree would be watched.
fn source_folders<'a>(root: &Path, inputs: impl Iterator<Item = &'a PathBuf>) -> Vec<PathBuf> {
    let mut folders = vscode_sources::outside_sources(root, &[]);
    folders.retain(|folder| !root.starts_with(folder));
    for file in inputs {
        let is_covered = file.starts_with(root)
            || is_ignored(file)
            || folders.iter().any(|folder| file.starts_with(folder));
        let parent = file.parent().filter(|parent| !root.starts_with(parent));
        if let Some(parent) = parent.filter(|_| !is_covered) {
            folders.push(parent.to_path_buf());
        }
    }
    folders
}

/// The folders to watch besides the extension's own: those of the config files it names, which may
/// lie outside it, those of its sources, and vscode-svelte's own.
fn outside_folders<'a>(
    root: &Path,
    settings: &Settings,
    inputs: impl Iterator<Item = &'a PathBuf>,
) -> Vec<PathBuf> {
    let config_files = [
        Some(&settings.pages_config_file),
        settings.host_config_file.as_ref(),
    ];
    let own = OWN_SOURCE_FOLDERS.map(|folder| framework::folder().join(folder));
    let mut folders: Vec<PathBuf> = config_files
        .into_iter()
        .flatten()
        .filter_map(|file| file.parent().map(PathBuf::from))
        .chain(own)
        .chain(source_folders(root, inputs))
        .filter(|folder| !folder.starts_with(root))
        .collect();
    folders.sort();
    folders.dedup();
    folders
}

impl Session {
    /// Brings what runs the extension up to date: the installed copy, or the web bridge.
    fn apply_sync(&mut self, answer: &Answer, wanted: Sync) -> bool {
        if self.options.is_web {
            return self.web.sync(&self.options, answer, wanted);
        }
        sync::sync(&self.options, answer, wanted)
    }

    /// Runs the task and takes its answer.
    pub(super) fn run(&mut self, ask: Ask) -> Result<()> {
        let kept = (!ask.is_config_read).then_some(&self.config);
        let answer = ask_task(&self.options, kept, ask, self.page_imports).inspect_err(|_| {
            // The next change tries again, whatever it is
            self.gate.force();
        })?;
        self.take(answer, ask)
    }

    pub(super) fn take(&mut self, answer: Answer, ask: Ask) -> Result<()> {
        let is_synced = ask
            .sync
            .is_none_or(|wanted| self.apply_sync(&answer, wanted));
        if !is_synced {
            self.gate.force();
        }
        if let Some(declarations) = answer.declarations {
            self.declarations.record(declarations.inputs);
        }
        self.config = answer.config;
        self.settings = answer.settings;
        self.watch_outside();
        let command = answer.pages.and_then(|pages| pages.command);
        let Some((command, start)) = command.zip(ask.pages) else {
            return Ok(());
        };
        let is_unchanged = start == PagesStart::IfDifferent && self.pages.runs(&command);
        if is_unchanged {
            return Ok(());
        }
        self.pages.start(command)
    }

    /// A config file or source named now may lie in a folder not watched yet.
    pub(super) fn watch_outside(&mut self) {
        let inputs = self.declarations.inputs().chain(self.side.inputs());
        let folders = outside_folders(&self.options.root, &self.settings, inputs);
        let known: Vec<PathBuf> = self.outside.watched().cloned().collect();
        self.outside.update(&folders);
        let added = folders.into_iter().filter(|folder| !known.contains(folder));
        // Seen as they are now, so only a later edit counts
        self.contents.update(added);
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::outside_folders;
    use crate::tasks::answer::Settings;

    #[test]
    fn watches_the_workspace_packages_and_the_folders_of_outside_inputs(
    ) -> Result<(), Box<dyn std::error::Error>> {
        let base = tempfile::tempdir()?;
        let workspace = hot_core::canonical(base.path())?;
        let root = workspace.join("extension");
        for folder in ["extension", "lib/src", "loose"] {
            fs::create_dir_all(workspace.join(folder))?;
        }
        fs::write(
            root.join("tsconfig.json"),
            r#"{ "compilerOptions": { "paths": { "@lib/*": ["../lib/*"], "~/*": ["../*"] } } }"#,
        )?;
        let settings = Settings::sample(&root, None);
        let inputs = [
            root.join("entrypoints/a.ts"),
            workspace.join("lib/src/b.ts"),
            workspace.join("loose/c.ts"),
            workspace.join("node_modules/d/e.js"),
        ];
        let found = outside_folders(&root, &settings, inputs.iter());
        let inside: Vec<_> = found
            .iter()
            .filter(|folder| folder.starts_with(&workspace))
            .collect();
        assert_eq!(inside, [&workspace.join("lib"), &workspace.join("loose")]);
        Ok(())
    }
}
