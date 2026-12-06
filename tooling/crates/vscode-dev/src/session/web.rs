//! `--web`: instead of an installed copy, the dev task's loader options go to the Node process that
//! serves the web extension host, one JSON line per sync. It ends with its input, so with this one.

use std::io::Write;
use std::path::Path;
use std::process::{Child, Stdio};

use serde::Serialize;
use serde_json::Value;

use crate::support::error::{Error, Result};
use crate::support::framework;

const CLI_SCRIPT: &str = "src/cli.ts";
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
pub(super) struct Stage<'a> {
    pub(super) folder: &'a Path,
    pub(super) extensions_dir: &'a Path,
}

/// The bridge process, started with the first options.
#[derive(Debug, Default)]
pub(super) struct WebBridge(Option<Child>);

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
                .map_err(Error::context("cannot start node"))?;
            self.0 = Some(child);
        }
        self.0.as_mut().ok_or(Error::Failed("the web bridge"))
    }

    /// Hands the bridge the options as they are now.
    pub(super) fn send(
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
            return Err(Error::Failed("the web bridge"));
        };
        input
            .write_all(&line)
            .map_err(Error::context("cannot write to the web bridge"))
    }
}
