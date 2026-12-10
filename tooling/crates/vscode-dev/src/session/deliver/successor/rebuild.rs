//! Has cargo write this program anew while it runs, its name never left without a program.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use xxhash_rust::xxh3::Xxh3;

use crate::support::error::{Error, Result};
use crate::support::framework::{self, BUILD_OUTPUT, TOOLING_FOLDER};
use crate::watching::contents::{files_under, hash};

const PACKAGE: &str = env!("CARGO_PKG_NAME");
/// Where a release build puts its programs, in the build folder.
const PROFILE_FOLDER: &str = "release";
/// Where cargo links a program before it copies it beside.
const LINK_FOLDER: &str = "deps";
/// How the extension of a file that only an earlier build needed ends.
const REPLACED_EXTENSION: &str = "replaced";

/// The folder, from the workspace's, of the peer repository whose crates the workspace links by path.
const PEER_TOOLING: &str = "../../intellij-svelte/tooling";
const CRATES_FOLDER: &str = "crates";
/// The files of a workspace folder that decide what its crates build to.
const WORKSPACE_FILES: [&str; 2] = ["Cargo.toml", "Cargo.lock"];
/// What a crate's file must end with to decide what it builds to.
const INPUT_EXTENSIONS: [&str; 3] = ["rs", "toml", "lock"];
/// Beside a built program: what its inputs and the program itself were when it was built.
const STAMP_EXTENSION: &str = "inputs";

/// Which run of cargo the files are moved out of the way of, so each run has names of its own.
#[derive(Debug, Clone, Copy)]
enum Attempt {
    First,
    Second,
}

impl Attempt {
    const fn tag(self) -> &'static str {
        match self {
            Self::First => "first",
            Self::Second => "second",
        }
    }
}

/// The names a program has in the build folder: Windows locks what runs, but lets it be renamed,
/// and the linker writes both.
fn names(program: &Path) -> Vec<PathBuf> {
    let Some((folder, extension)) = program.parent().zip(program.extension()) else {
        return vec![program.to_path_buf()];
    };
    let linked = folder
        .join(LINK_FOLDER)
        .join(PACKAGE.replace('-', "_"))
        .with_extension(extension);
    [program.to_path_buf(), linked]
        .into_iter()
        .filter(|name| name.is_file())
        .collect()
}

/// Removes what earlier builds renamed, where nothing runs it anymore.
fn clear_replaced(program: &Path) {
    let folders = program
        .parent()
        .into_iter()
        .flat_map(|folder| [folder.to_path_buf(), folder.join(LINK_FOLDER)]);
    for entry in folders.flat_map(fs::read_dir).flatten().flatten() {
        let file = entry.path();
        let is_replaced = file
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| extension.ends_with(REPLACED_EXTENSION));
        if is_replaced {
            // One still running stays until a later build
            drop(fs::remove_file(file));
        }
    }
}

/// Moves what the next build writes out of the way, as a running program locks its names, and
/// returns each name with where its file went. A copy takes the program's name at once, so whoever
/// starts it while cargo runs finds the last build.
fn move_aside(program: &Path, attempt: Attempt) -> Result<Vec<(PathBuf, PathBuf)>> {
    let tag = format!("{}-{}", std::process::id(), attempt.tag());
    let mut moved = Vec::new();
    for name in names(program) {
        let aside = name.with_extension(format!("{tag}-{REPLACED_EXTENSION}"));
        let is_program = name == program;
        let copy = name.with_extension(format!("{tag}-copy-{REPLACED_EXTENSION}"));
        if is_program {
            fs::copy(&name, &copy).map_err(Error::on("cannot copy", &name))?;
        }
        fs::rename(&name, &aside).map_err(Error::on("cannot rename", &name))?;
        if is_program {
            fs::rename(&copy, &name).map_err(Error::on("cannot put a copy at", &name))?;
        }
        moved.push((name, aside));
    }
    Ok(moved)
}

/// Whether something runs `program`, which Windows then lets nothing write.
fn is_locked(program: &Path) -> bool {
    program.is_file() && fs::File::options().write(true).open(program).is_err()
}

/// Has `cargo` write `program` anew; a failed build gets the old names back.
fn rebuild(program: PathBuf, mut cargo: impl FnMut() -> bool) -> Result<Option<PathBuf>> {
    clear_replaced(&program);
    let moved = if cfg!(windows) {
        move_aside(&program, Attempt::First)?
    } else {
        Vec::new()
    };
    let mut is_built = cargo();
    // Whoever started the copy during the build locks it, so cargo could not write over it
    let is_blocked = cfg!(windows) && !is_built && is_locked(&program);
    if is_blocked {
        move_aside(&program, Attempt::Second)?;
        is_built = cargo();
    }
    let is_written = is_built && program.is_file();
    if is_written {
        return Ok(Some(program));
    }
    for (name, aside) in moved {
        if !name.exists() {
            fs::rename(&aside, &name).map_err(Error::on("cannot restore", &name))?;
        }
    }
    Ok(None)
}

/// One hash of every file the crates of the workspace, and those it links by path from the peer
/// repository, are built from.
fn inputs_hash(workspace: &Path) -> u64 {
    let mut files = Vec::new();
    for tooling in [workspace.to_path_buf(), workspace.join(PEER_TOOLING)] {
        files.extend(WORKSPACE_FILES.map(|name| tooling.join(name)));
        let crates = files_under(&tooling.join(CRATES_FOLDER));
        files.extend(crates.into_iter().filter(|file| {
            let extension = file.extension().and_then(|found| found.to_str());
            extension.is_some_and(|found| INPUT_EXTENSIONS.contains(&found))
        }));
    }
    files.sort();
    let mut hasher = Xxh3::new();
    for file in files {
        hasher.update(file.to_string_lossy().as_bytes());
        // A manifest the workspace does not have reads as 0, like an unreadable file
        hasher.update(&hash(&file).unwrap_or(0).to_le_bytes());
    }
    hasher.digest()
}

/// What the built `program` and the `inputs` it was built from say together, so a program written
/// by any other build does not pass for the one built from these inputs.
fn stamp(program: &Path, inputs: u64) -> Option<String> {
    let found = fs::metadata(program).ok()?;
    let since = found.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
    Some(format!(
        "{inputs:016x} {} {}",
        found.len(),
        since.as_nanos()
    ))
}

fn stamp_file(program: &Path) -> PathBuf {
    let mut file = program.as_os_str().to_owned();
    file.push(".");
    file.push(STAMP_EXTENSION);
    PathBuf::from(file)
}

/// As [`rebuild`], but cargo does not run when the last build of `program` was made from these
/// `inputs`: it is the program a build would write.
fn rebuild_if_changed(
    program: PathBuf,
    inputs: u64,
    cargo: impl FnMut() -> bool,
) -> Result<Option<PathBuf>> {
    let stamped = fs::read_to_string(stamp_file(&program)).ok();
    let is_current = stamped.is_some() && stamped == stamp(&program, inputs);
    if is_current {
        return Ok(Some(program));
    }
    let built = rebuild(program, cargo)?;
    if let Some(found) = &built {
        let written = stamp(found, inputs).map(|text| fs::write(stamp_file(found), text));
        if let Some(Err(error)) = written {
            eprintln!("cannot note what vscode-dev was built from: {error}");
        }
    }
    Ok(built)
}

/// Builds this program from its sources; returns it, or `None` when the build failed, which leaves
/// everything as it was. The one running may be a copy elsewhere, so the build's own output is
/// what counts.
pub(in crate::session) fn build() -> Result<Option<PathBuf>> {
    let workspace = framework::folder().join(TOOLING_FOLDER);
    let program = workspace
        .join(BUILD_OUTPUT)
        .join(PROFILE_FOLDER)
        .join(format!("{PACKAGE}{}", std::env::consts::EXE_SUFFIX));
    rebuild_if_changed(program, inputs_hash(&workspace), || {
        framework::cargo_release_build(&workspace)
            .args(["--package", PACKAGE])
            .status()
            .is_ok_and(|found| found.success())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn program(case: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("successor-{case}-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        folder.join(format!("{PACKAGE}{}", std::env::consts::EXE_SUFFIX))
    }

    #[test]
    fn takes_what_cargo_wrote_though_this_program_runs_elsewhere() {
        let program = program("built");
        let built = rebuild(program.clone(), || fs::write(&program, "next").is_ok()).unwrap();
        assert_eq!(built, Some(program.clone()));
        fs::remove_dir_all(program.parent().unwrap()).unwrap();
    }

    #[test]
    fn builds_again_only_when_the_inputs_or_the_program_differ() {
        let program = program("stamped");
        let write = |text: &str| fs::write(&program, text).is_ok();
        let mut runs = 0;
        let mut build = |inputs: u64, text: &'static str| {
            let _ = rebuild_if_changed(program.clone(), inputs, || {
                runs += 1;
                write(text)
            });
        };
        build(1, "first");
        build(1, "never written");
        build(2, "second");
        assert_eq!(runs, 2);
        assert_eq!(fs::read_to_string(&program).unwrap(), "second");
        // Another build wrote the program since
        fs::write(&program, "someone else's").unwrap();
        let mut again = 0;
        rebuild_if_changed(program.clone(), 2, || {
            again += 1;
            fs::write(&program, "third").is_ok()
        })
        .unwrap();
        assert_eq!(again, 1);
        fs::remove_dir_all(program.parent().unwrap()).unwrap();
    }

    #[test]
    fn keeps_the_old_program_when_the_build_fails() {
        let program = program("failed");
        fs::write(&program, "old").unwrap();
        assert_eq!(rebuild(program.clone(), || false).unwrap(), None);
        assert_eq!(fs::read_to_string(&program).unwrap(), "old");
        fs::remove_dir_all(program.parent().unwrap()).unwrap();
    }

    #[test]
    fn the_program_can_be_started_while_cargo_runs() {
        let program = program("running");
        fs::write(&program, "old").unwrap();
        let mut during = None;
        rebuild(program.clone(), || {
            during = fs::read_to_string(&program).ok();
            fs::write(&program, "next").is_ok()
        })
        .unwrap();
        assert_eq!(during.as_deref(), Some("old"));
        assert_eq!(fs::read_to_string(&program).unwrap(), "next");
        fs::remove_dir_all(program.parent().unwrap()).unwrap();
    }
}
