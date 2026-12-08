//! `--web`: instead of an installed copy, the dev task's loader options go to the Node process that
//! serves the web extension host, one JSON line per sync. It ends with its input, so with this one.

use std::io::Write;
use std::path::Path;
use std::process::{Child, Stdio};

use serde::Serialize;
use serde_json::Value;

use crate::command::Options;
use crate::install::{stage, Install};
use crate::session::deliver::sync::{report_manifest, Sync};
use crate::support::error::{Error, Result};
use crate::support::framework::{self, CLI_SCRIPT};
use crate::tasks::answer::{Answer, Loader};

const BRIDGE: &str = "the web bridge";
/// The command of the CLI that serves the web extension host.
const BRIDGE_COMMAND: &str = "web-bridge";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Line<'a> {
    options: &'a Value,
    is_restart_needed: bool,
    staged: Stage<'a>,
}

/// Where the extension is staged, and the folder of the installed extensions.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Stage<'a> {
    folder: &'a Path,
    extensions_dir: &'a Path,
}

/// The bridge process, started with the first options.
#[derive(Debug, Default)]
pub(in crate::session) struct WebBridge(Option<Child>);

impl WebBridge {
    fn running(&mut self, root: &Path) -> Result<&mut Child> {
        let is_ended = self
            .0
            .as_mut()
            .is_none_or(|child| !matches!(child.try_wait(), Ok(None)));
        if is_ended {
            let child = framework::node()
                .arg(framework::folder().join(CLI_SCRIPT))
                .arg(BRIDGE_COMMAND)
                .current_dir(root)
                .stdin(Stdio::piped())
                .spawn()
                .map_err(Error::context(framework::CANNOT_START_NODE))?;
            self.0 = Some(child);
        }
        self.0.as_mut().ok_or(Error::Failed(BRIDGE))
    }

    fn stage_and_send(
        &mut self,
        options: &Options,
        answer: &Answer,
        loader: &Loader,
        wanted: Sync,
    ) -> Result<()> {
        let staged = stage(&Install {
            root: &options.root,
            extensions_dir: &options.extensions_dir,
            loader,
            runtime_folder: &answer.settings.runtime_folder,
            companion_files: &answer.settings.companion_files,
            is_lazy_activation: false,
        })?;
        report_manifest(staged.is_contributions_changed, &staged.notices);
        self.send(
            &options.root,
            &loader.options,
            wanted.is_restart_needed,
            Stage {
                folder: &staged.folder,
                extensions_dir: &options.extensions_dir,
            },
        )
    }

    /// Stages the extension and hands the bridge its options; returns whether it did.
    pub(in crate::session) fn sync(
        &mut self,
        options: &Options,
        answer: &Answer,
        wanted: Sync,
    ) -> bool {
        // The task said why it has none
        let Some(loader) = &answer.loader else {
            return false;
        };
        self.stage_and_send(options, answer, loader, wanted)
            .inspect_err(|error| eprintln!("{error}"))
            .is_ok()
    }

    /// Hands the bridge the options as they are now.
    fn send(
        &mut self,
        root: &Path,
        options: &Value,
        is_restart_needed: bool,
        staged: Stage<'_>,
    ) -> Result<()> {
        let mut line = serde_json::to_vec(&Line {
            options,
            is_restart_needed,
            staged,
        })
        .map_err(Error::Encode)?;
        line.push(b'\n');
        let Some(input) = self.running(root)?.stdin.as_mut() else {
            return Err(Error::Failed(BRIDGE));
        };
        input
            .write_all(&line)
            .map_err(Error::context("cannot write to the web bridge"))
    }
}
