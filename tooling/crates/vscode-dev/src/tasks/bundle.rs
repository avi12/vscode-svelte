//! The Node process that bundles the entrypoints beside the host modules and pages, on the code
//! `build` bundles them with: `src/commands/build/side/task.ts`.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::support::entries::Entry;
use crate::support::error::Result;
use crate::support::framework;
use crate::tasks;

const BUNDLE_MODULE: &str = "src/commands/build/side/task.ts";
/// Calls the module Node is given as its argument: importing it does nothing by itself.
const RUN: &str = "const { pathToFileURL } = await import('node:url'); \
                   await (await import(pathToFileURL(process.argv[1]).href)).runBundleTask();";

#[derive(Serialize)]
struct Request<'a> {
    root: &'a Path,
    entries: &'a [Entry],
}

/// What the task bundled.
#[derive(Debug, Deserialize)]
pub(crate) struct Bundled {
    /// Every source file a bundle is made from, absolute.
    pub(crate) inputs: Vec<PathBuf>,
    /// Every file written, from the extension folder.
    pub(crate) outputs: Vec<String>,
    /// The files that announce a new version to what is open, installed after the outputs.
    pub(crate) signals: Vec<String>,
}

/// Bundles `entries` of the extension in `root`.
pub(crate) fn bundle(root: &Path, entries: &[Entry]) -> Result<Bundled> {
    let mut node = framework::node();
    node.args(["--input-type=module", "--eval", RUN])
        .arg(framework::folder().join(BUNDLE_MODULE));
    tasks::ask(node, root, &Request { root, entries })
}
