//! What the loop asks of the dev task, and what it takes of the answer.

use std::path::{Path, PathBuf};

use serde_json::Value;

use crate::command::Options;
use crate::session::deliver::sync::{self, Sync};
use crate::session::Session;
use crate::support::error::Result;
use crate::support::framework;
use crate::tasks::answer::{Answer, Settings};
use crate::tasks::{self, Request};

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

pub(super) fn ask_task(options: &Options, config: Option<&Value>, ask: Ask) -> Result<Answer> {
    tasks::run(&Request {
        root: &options.root,
        config,
        is_declarations_wanted: ask.is_declarations_wanted,
        is_pages_wanted: ask.pages.is_some(),
        is_loader_wanted: ask.sync.is_some(),
    })
}

/// The folders to watch besides the extension's own: those of the config files it names, which may
/// lie outside it, and vscode-svelte's own.
fn outside_folders(root: &Path, settings: &Settings) -> Vec<PathBuf> {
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
        .chain([framework::own_sources()])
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
        let answer = ask_task(&self.options, kept, ask).inspect_err(|_| {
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

    /// A config file the configuration names now may lie in a folder not watched yet.
    fn watch_outside(&mut self) {
        let folders = outside_folders(&self.options.root, &self.settings);
        let known: Vec<PathBuf> = self.outside.watched().cloned().collect();
        self.outside.update(&folders);
        let added = folders.into_iter().filter(|folder| !known.contains(folder));
        // Seen as they are now, so only a later edit counts
        self.contents.update(added);
    }
}
