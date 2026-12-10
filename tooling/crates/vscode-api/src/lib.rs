//! Generates `src/shared/api/`'s tables from `@types/vscode` and the proposed API snapshot, driven
//! by the decision table `src/shared/api/decisions.json`. The tool is Rust; what it emits is the
//! `TypeScript` that extension code and the page client import.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use rayon::prelude::*;

mod build;
mod error;
#[cfg(test)]
mod golden;
mod model;
mod parse;
mod render;
mod typescript;

pub use error::{Error, FileAction, Result};

use model::DecisionEntry;
use render::{api_path, Output, GENERATED_FOLDER};

/// The proposed API snapshot the tables were built from, compiled in so a check can name its proposals.
const SNAPSHOT: &str = include_str!("../../../../scripts/api/proposed/bundle.d.ts");

/// The names of the proposals the generated tables know, in the snapshot's order. A member of any
/// other proposal is not in the tables, so an extension that enables one still has no typed access.
#[must_use]
pub fn proposal_names() -> Vec<&'static str> {
    build::split_proposals(SNAPSHOT)
        .into_iter()
        .map(|proposal| proposal.name)
        .collect()
}

const STABLE_TYPES: &str = "node_modules/@types/vscode/index.d.ts";
const PROPOSED_BUNDLE: &str = "scripts/api/proposed/bundle.d.ts";
const DECISIONS_FILE: &str = api_path!("decisions.json");

/// What a run does with the generated files.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// Writes them, and removes any that is no longer generated.
    Write,
    /// Writes nothing and fails when a file differs from what the sources produce.
    Check,
}

fn read(root: &Path, relative: &str) -> Result<String> {
    let path = root.join(relative);
    fs::read_to_string(&path).map_err(|source| Error::File {
        action: FileAction::Read,
        path,
        source,
    })
}

pub(crate) fn outputs(root: &Path) -> Result<Vec<Output>> {
    let decisions_path = root.join(DECISIONS_FILE);
    let decisions: HashMap<String, DecisionEntry> =
        serde_json::from_str(&read(root, DECISIONS_FILE)?).map_err(|source| Error::Decisions {
            path: decisions_path,
            source,
        })?;
    let bundle = read(root, PROPOSED_BUNDLE)?;
    let proposals = build::split_proposals(&bundle);
    if proposals.is_empty() {
        return Err(Error::EmptyBundle);
    }
    let tables = build::tables(&read(root, STABLE_TYPES)?, &proposals, &decisions)?;
    let mut files = render::files(&tables);
    files.push(Output {
        path: typescript::TYPES_FILE.to_owned(),
        text: typescript::types_file()?,
    });
    Ok(files)
}

fn generated_files(folder: &Path, into: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            generated_files(&path, into);
        } else {
            into.push(path);
        }
    }
}

fn write(root: &Path, output: &Output) -> Result<()> {
    let path = root.join(&output.path);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|source| Error::File {
            action: FileAction::Create,
            path: parent.to_path_buf(),
            source,
        })?;
    }
    fs::write(&path, &output.text).map_err(|source| Error::File {
        action: FileAction::Write,
        path,
        source,
    })
}

/// Generates the tables of the repository at `root`; returns how many files it holds.
pub fn run(root: &Path, mode: Mode) -> Result<usize> {
    let wanted = outputs(root)?;
    let mut present = Vec::new();
    generated_files(&root.join(GENERATED_FOLDER), &mut present);
    let generated: HashSet<PathBuf> = wanted
        .iter()
        .map(|output| root.join(&output.path))
        .collect();
    let stale: Vec<PathBuf> = present
        .into_iter()
        .filter(|path| !generated.contains(path))
        .collect();
    let is_check = mode == Mode::Check;
    if is_check {
        let mut problems: Vec<String> = wanted
            .par_iter()
            .filter(|output| {
                fs::read_to_string(root.join(&output.path)).ok().as_ref() != Some(&output.text)
            })
            .map(|output| output.path.clone())
            .collect();
        problems.extend(
            stale
                .iter()
                .map(|path| format!("{} is no longer generated", path.display())),
        );
        return if problems.is_empty() {
            Ok(wanted.len())
        } else {
            Err(Error::Drift(problems))
        };
    }
    for path in stale {
        fs::remove_file(&path).map_err(|source| Error::File {
            action: FileAction::Remove,
            path,
            source,
        })?;
    }
    wanted
        .par_iter()
        .try_for_each(|output| write(root, output))?;
    Ok(wanted.len())
}
