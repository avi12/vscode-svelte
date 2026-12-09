//! The Node process that bundles the entrypoints beside the host modules and pages, on the code
//! `build` bundles them with: `src/commands/build/side/task.ts`.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::support::entries::Entry;
use crate::support::error::Result;
use crate::support::framework;
use crate::tasks;

pub(super) const BUNDLE_MODULE: &str = "src/commands/build/side/task.ts";
/// Calls the module Node is given as its argument: importing it does nothing by itself.
const RUN: &str = "const { pathToFileURL } = await import('node:url'); \
                   await (await import(pathToFileURL(process.argv[1]).href)).runBundleTask();";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Request<'a> {
    root: &'a Path,
    entries: &'a [Entry],
    /// Whether workers and servers run in a web worker.
    is_web: bool,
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
pub(crate) fn bundle(root: &Path, entries: &[Entry], is_web: bool) -> Result<Bundled> {
    let mut node = framework::node();
    node.args(["--input-type=module", "--eval", RUN])
        .arg(framework::folder().join(BUNDLE_MODULE));
    let request = Request {
        root,
        entries,
        is_web,
    };
    tasks::ask(node, root, &request)
}
