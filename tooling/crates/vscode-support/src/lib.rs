//! Which JavaScript and CSS an extension can use: every feature the web's data (`web-features`)
//! and TC39's finished proposals name, the first VS Code that has it, and what the framework does
//! for the older ones. That a feature is native is computed from the engines of each VS Code; any
//! other needs a row in `scripts/support/map`, and one without it is a problem.

use std::path::Path;
#[cfg(test)]
use std::path::PathBuf;

mod data;
pub mod engines;
mod error;
mod model;
mod problems;
mod render;
mod snapshot;

pub use error::{Error, Result};
pub use vscode_report::Mode;

use data::Map;
use engines::{Engines, Version};
use model::{Model, Sources};
use vscode_report::{read, settle, write};

/// Where the table is written, from the repository's root.
const OUTPUT: &str = "docs/guide/language-support-table.md";
/// The guide it belongs to, beside it.
const OUTPUT_GUIDE: &str = "language-support.md";
const WEB_DATA: &str = "node_modules/web-features/data.json";
const WEB_PACKAGE: &str = "node_modules/web-features/package.json";
/// Where the list of finished proposals is kept, from the repository's root.
const SNAPSHOT_FILE: &str = "scripts/support/map/proposals-snapshot.json";

#[derive(serde::Deserialize)]
struct Package {
    version: String,
}

/// The model of the repository at `root`, with the engines and the map that are compiled in.
fn load(root: &Path, map: Map) -> Result<Model> {
    let Package { version } = data::parse(
        "the package.json of web-features",
        &read(&root.join(WEB_PACKAGE))?,
    )?;
    let oldest = Version::lowest_of(&data::scaffolded_range()?).ok_or_else(|| {
        Error::Problems(vec![
            "the scaffold's engines.vscode names no version".to_owned()
        ])
    })?;
    let engines = Engines::load().map_err(|source| Error::Data {
        name: "engines.generated.json",
        source,
    })?;
    Model::build(Sources {
        web: data::web_features(&read(&root.join(WEB_DATA))?)?,
        web_version: version,
        map,
        engines,
        oldest,
    })
    .ok_or_else(|| Error::Problems(vec!["engines.generated.json is empty".to_owned()]))
}

/// Writes the table of the repository at `root`, or checks it. Fails with every problem of the map,
/// which is still written in `Mode::Write`.
pub fn run(root: &Path, mode: Mode) -> Result<()> {
    let model = load(root, Map::load()?)?;
    let mut found = problems::all(&model, root);
    let is_current = settle(&root.join(OUTPUT), &render::page(&model), mode)?;
    if !is_current {
        found.push(format!("{OUTPUT} is out of date: run vscode-dev support"));
    }
    if found.is_empty() {
        Ok(())
    } else {
        Err(Error::Problems(found))
    }
}

/// Takes the finished proposals of `list`, TC39's `finished-proposals.md` as it was on the day
/// `read`, and writes them where the table reads them from, under `root`.
pub fn snapshot_proposals(root: &Path, list: &Path, day: &str) -> Result<()> {
    let snapshot = snapshot::parse(&read(list)?, day);
    if snapshot.finished.is_empty() {
        return Err(Error::NoProposals);
    }
    let text = serde_json::to_string_pretty(&snapshot).map_err(|source| Error::Data {
        name: SNAPSHOT_FILE,
        source,
    })?;
    Ok(write(&root.join(SNAPSHOT_FILE), &format!("{text}\n"))?)
}

/// How far the repository is above this crate.
#[cfg(test)]
const REPOSITORY_DEPTH: usize = 3;

/// The repository these sources are in, whose map and web data the tests read.
#[cfg(test)]
fn repository() -> PathBuf {
    let own = Path::new(env!("CARGO_MANIFEST_DIR"));
    own.ancestors()
        .nth(REPOSITORY_DEPTH)
        .map_or_default(Path::to_path_buf)
}
