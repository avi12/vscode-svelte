//! Writes `PARITY.md`: each member of VS Code's API takes the first counterpart that is
//! comparable (a web standard, else `chrome.*`, else VS Code's API as it is), and the curated rows
//! of that mapping (`scripts/parity/map`) are checked against the installed types, TypeScript's web
//! libraries, a snapshot of `@types/chrome` and what the package exports.
//!
//! Which names the package exports is the TypeScript checker's to say, so the caller answers it.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

mod data;
mod enumerate;
mod error;
mod model;
mod problems;
mod render;

pub use error::{Error, Result};

use data::Mapping;
use enumerate::web::{Globals, LIBRARIES};
use model::Model;

/// Where the report is written, from the repository's root.
const OUTPUT: &str = "PARITY.md";
const VSCODE_TYPES: &str = "node_modules/@types/vscode/index.d.ts";
const TYPESCRIPT_FOLDER: &str = "node_modules/typescript";
const CHROME_TYPES: &str = "index.d.ts";
const CHROME_PACKAGE: &str = "package.json";
/// Where the snapshot of `@types/chrome` is kept, from the repository's root.
const SNAPSHOT_FILE: &str = "scripts/parity/map/chrome-snapshot.json";

/// How many hyphens make a table's rule.
const RULE_WIDTH: usize = 3;
/// How deep this crate is in the repository, which the tests read.
#[cfg(test)]
const REPOSITORY_DEPTH: usize = 3;

/// What a run does with the report.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// Writes it.
    Write,
    /// Writes nothing and fails when it differs from what the sources produce.
    Check,
}

fn read(path: &Path) -> Result<String> {
    fs::read_to_string(path).map_err(|source| Error::File {
        action: "cannot read",
        path: path.to_path_buf(),
        source,
    })
}

#[derive(serde::Deserialize)]
struct Package {
    version: String,
}

fn typescript_version(root: &Path) -> Result<(String, PathBuf)> {
    let folder = root.join(TYPESCRIPT_FOLDER);
    let path = folder.join("package.json");
    let Package { version } =
        serde_json::from_str(&read(&path)?).map_err(|source| Error::Data {
            name: "the package.json of typescript",
            source,
        })?;
    Ok((version, folder.join("lib")))
}

/// Everything enumerated from the files on disk: the members of `vscode`, the web globals and the
/// version of TypeScript they come from.
fn enumerate(root: &Path) -> Result<(indexmap::IndexSet<String>, Globals, String)> {
    let (version, library_folder) = typescript_version(root)?;
    let (members, globals) = rayon::join(
        || enumerate::vscode::members(&read(&root.join(VSCODE_TYPES))?),
        || {
            let sources = LIBRARIES
                .iter()
                .map(|name| {
                    let file = format!("lib.{name}.d.ts");
                    Ok((file.clone(), read(&library_folder.join(file))?))
                })
                .collect::<Result<Vec<_>>>()?;
            let named: Vec<(&str, &str)> = sources
                .iter()
                .map(|(name, text)| (name.as_str(), text.as_str()))
                .collect();
            Globals::read(&named)
        },
    );
    Ok((members?, globals?, version))
}

/// Line endings and table padding are the formatter's to choose.
fn unpadded(markdown: &str) -> String {
    let mut text = String::with_capacity(markdown.len());
    let mut hyphens = 0_usize;
    let flush = |text: &mut String, hyphens: &mut usize| {
        // A run of three or more is a table's rule, whatever its width
        let is_rule = *hyphens >= RULE_WIDTH;
        let kept = if is_rule { RULE_WIDTH } else { *hyphens };
        text.push_str(&"-".repeat(kept));
        *hyphens = 0;
    };
    for character in markdown
        .chars()
        .filter(|found| !matches!(found, ' ' | '\t' | '\r'))
    {
        let is_hyphen = character == '-';
        if is_hyphen {
            hyphens += 1;
        } else {
            flush(&mut text, &mut hyphens);
            text.push(character);
        }
    }
    flush(&mut text, &mut hyphens);
    text
}

/// Writes the report of the repository at `root`, or checks it; `exported` tells which of the
/// claims it is given (`web.…`, `page.…`, `window.…`) the package exports. Fails with every
/// problem of the mapping, which is still written in `Mode::Write`.
pub fn run<Exports>(root: &Path, mode: Mode, exported: Exports) -> Result<()>
where
    Exports: FnOnce(&[String]) -> Result<Vec<String>> + Send,
{
    let mapping = Mapping::load()?;
    let claims = model::claims(&mapping);
    let (enumerated, exports) = rayon::join(|| enumerate(root), || exported(&claims));
    let exported: HashSet<String> = exports?.into_iter().collect();
    let model = Model::build(mapping, enumerated?, exported)?;
    let mut found = problems::all(&model);
    let report = render::parity(&model);
    let path = root.join(OUTPUT);
    match mode {
        Mode::Write => fs::write(&path, &report).map_err(|source| Error::File {
            action: "cannot write",
            path,
            source,
        })?,
        Mode::Check => {
            let is_current = unpadded(&read(&path)?) == unpadded(&report);
            if !is_current {
                found.push(format!("{OUTPUT} is out of date: run vscode-dev parity"));
            }
        }
    }
    if found.is_empty() {
        Ok(())
    } else {
        Err(Error::Problems(found))
    }
}

/// Takes a snapshot of the `chrome.*` namespaces of the `@types/chrome` in `folder`, and writes
/// it where the report reads it from, under `root`.
pub fn snapshot_chrome(root: &Path, folder: &Path) -> Result<()> {
    let text = enumerate::chrome::snapshot(
        &read(&folder.join(CHROME_TYPES))?,
        &read(&folder.join(CHROME_PACKAGE))?,
    )?;
    let path = root.join(SNAPSHOT_FILE);
    fs::write(&path, text).map_err(|source| Error::File {
        action: "cannot write",
        path,
        source,
    })
}

/// The repository these sources are in, which the tests read the real mapping and types of.
#[cfg(test)]
fn repository() -> PathBuf {
    let own = Path::new(env!("CARGO_MANIFEST_DIR"));
    own.ancestors()
        .nth(REPOSITORY_DEPTH)
        .map_or_default(Path::to_path_buf)
}

#[cfg(test)]
mod tests {
    use crate::{repository, run, unpadded, Error, Mode};

    #[test]
    fn padding_and_line_endings_do_not_count() {
        assert_eq!(unpadded("| a |  b |\r\n| ------- | - |"), "|a|b|\n|---|-|");
        assert_eq!(unpadded("a - b -- c --- d"), "a-b--c---d");
        assert_eq!(unpadded("x-----"), "x---");
    }

    #[test]
    fn a_claim_that_is_not_exported_is_a_problem() {
        let Err(Error::Problems(found)) = run(&repository(), Mode::Check, |_| Ok(Vec::new()))
        else {
            panic!("the claims are exported by nothing");
        };
        assert!(found
            .iter()
            .any(|line| line.ends_with("which is not exported")));
        assert!(found.iter().any(|line| line.contains("claims web.")));
    }
}
