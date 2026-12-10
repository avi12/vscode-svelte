//! `file-size`: the ratchet against bloated files. It counts the non-test, non-blank, non-comment
//! lines of every source file and fails when a file over the limit is new or has grown past the size
//! recorded in the baseline. `--update` only ever lowers the baseline; `--init` writes the first one
//! from the current tree.

use std::ffi::OsString;
use std::path::Path;
use std::process::{Command, ExitCode};

use rayon::prelude::*;

use crate::{words, Error, Result};

mod baseline;
mod count;
mod paths;

use baseline::{Verdict, LIMIT};

const UPDATE_FLAG: &str = "--update";
const INIT_FLAG: &str = "--init";
const BASELINE_PATH: &str = "scripts/file-size-baseline.json";
/// Every file, tracked or not yet added.
const LIST_FILES: [&str; 6] = [
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
    "--deduplicate",
];

/// Code line counts by repository path, in the order they were found.
type Sizes = Vec<(String, usize)>;

/// What a run does with the sizes.
#[derive(Debug, Clone, Copy)]
enum Mode {
    Check,
    Update,
    Init,
}

pub(crate) fn command(repository: &Path, arguments: &[OsString]) -> Result<ExitCode> {
    let mode = match words(arguments)?[..] {
        [] => Mode::Check,
        [UPDATE_FLAG] => Mode::Update,
        [INIT_FLAG] => Mode::Init,
        _ => return Err(Error::Usage),
    };
    let file = repository.join(BASELINE_PATH);
    let sizes = measure(repository)?;
    match mode {
        Mode::Init => {
            baseline::write(&file, baseline::offenders(sizes))?;
            println!("Wrote {BASELINE_PATH}");
        }
        Mode::Update => {
            baseline::write(&file, baseline::tighten(&sizes, baseline::read(&file)?))?;
            println!("Tightened {BASELINE_PATH}");
        }
        Mode::Check => return Ok(report(&sizes, &baseline::read(&file)?)),
    }
    Ok(ExitCode::SUCCESS)
}

fn report(sizes: &Sizes, recorded: &Sizes) -> ExitCode {
    let mut code = ExitCode::SUCCESS;
    for finding in baseline::judge(sizes, recorded) {
        let (path, size) = (finding.path, finding.size);
        match finding.verdict {
            Verdict::Shrunk { recorded } => println!(
                "shrunk: {path} is {size} lines (baseline {recorded}) - tighten with: bun run lint:size {UPDATE_FLAG}"
            ),
            Verdict::Fail { recorded } => {
                let allowed = recorded.unwrap_or(LIMIT);
                eprintln!(
                    "{path}: {size} lines of non-test code, allowed {allowed} - split it by concern into a semantic subfolder"
                );
                code = ExitCode::FAILURE;
            }
        }
    }
    code
}

/// The code line count of every measured file of `repository`.
fn measure(repository: &Path) -> Result<Sizes> {
    let listed = Command::new("git")
        .args(LIST_FILES)
        .current_dir(repository)
        .output()
        .map_err(Error::file("cannot run git in", repository))?;
    if !listed.status.success() {
        let reason = String::from_utf8_lossy(&listed.stderr);
        return Err(Error::Invalid(format!("git ls-files failed: {reason}")));
    }
    let names = String::from_utf8_lossy(&listed.stdout);
    let measured: Vec<&str> = names
        .split('\0')
        .filter(|path| paths::is_measured(path))
        .collect();
    let sizes: Vec<Option<(String, usize)>> = measured
        .into_par_iter()
        .map(|path| {
            let file = repository.join(path);
            match std::fs::read(&file) {
                Ok(bytes) => {
                    let size = count::code_lines(path, &String::from_utf8_lossy(&bytes));
                    Ok(Some((path.to_owned(), size)))
                }
                // Listed by git and no longer on disk
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
                Err(error) => Err(Error::file("cannot read", &file)(error)),
            }
        })
        .collect::<Result<_>>()?;
    Ok(sizes.into_iter().flatten().collect())
}
