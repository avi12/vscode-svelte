//! Makes a folder hold exactly the files of the placed packages, copying only what changed.

use std::collections::HashSet;
use std::ffi::OsStr;
use std::fs::{self, File, FileTimes, Metadata};
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rayon::prelude::{IntoParallelRefIterator, ParallelIterator};
use vscode_sources::NODE_MODULES;

use crate::error::{Error, Result};
use crate::ship::closure::Placement;

/// How far apart two times of change may be for one set from the other, which a file system
/// rounds.
const TIME_ROUNDING: Duration = Duration::from_millis(2);

/// A file to have, and what it is a copy of.
struct Wanted {
    from: PathBuf,
    to: PathBuf,
}

/// Copies each placed package into `modules` and removes what else is there, `kept` aside.
/// Returns the copied files, absolute.
pub(super) fn packages(
    modules: &Path,
    placements: &[Placement],
    kept: &Path,
) -> Result<Vec<PathBuf>> {
    let listed: Result<Vec<Vec<Wanted>>> = placements
        .par_iter()
        .map(|placement| {
            // Its dependencies are placed on their own
            let files = files_under(&placement.source, Some(OsStr::new(NODE_MODULES)))?;
            Ok(files
                .into_iter()
                .map(|file| Wanted {
                    from: placement.source.join(&file),
                    to: placement.target.join(&file),
                })
                .collect())
        })
        .collect();
    let wanted: Vec<Wanted> = listed?.into_iter().flatten().collect();
    let targets: HashSet<&Path> = wanted
        .iter()
        .map(|file| file.to.as_path())
        .chain([kept])
        .collect();
    // What is stale goes first, so a copy can take its place
    files_under(modules, None)?
        .par_iter()
        .map(|file| modules.join(file))
        .filter(|file| !targets.contains(file.as_path()))
        .try_for_each(|file| remove(&file))?;
    wanted.par_iter().try_for_each(copy_changed)?;
    Ok(wanted.into_iter().map(|file| file.to).collect())
}

/// The files under `folder`, relative to it, without those under a folder named `skip`. A link to
/// a folder is no file, and is not entered.
fn files_under(folder: &Path, skip: Option<&OsStr>) -> Result<Vec<PathBuf>> {
    let mut files = Vec::new();
    let mut pending = vec![PathBuf::new()];
    while let Some(relative) = pending.pop() {
        let current = folder.join(&relative);
        let unreadable = |error| Error::file("cannot list", &current)(error);
        for entry in fs::read_dir(&current).map_err(unreadable)? {
            let entry = entry.map_err(unreadable)?;
            let name = entry.file_name();
            let is_skipped = skip == Some(name.as_os_str());
            if is_skipped {
                continue;
            }
            let kind = entry.file_type().map_err(unreadable)?;
            let file = relative.join(name);
            if kind.is_dir() {
                pending.push(file);
                continue;
            }
            let is_linked_folder = kind.is_symlink() && folder.join(&file).is_dir();
            if !is_linked_folder {
                files.push(file);
            }
        }
    }
    Ok(files)
}

fn remove(file: &Path) -> Result<()> {
    match fs::remove_file(file) {
        Err(error) if error.kind() != ErrorKind::NotFound => {
            Err(Error::file("cannot remove", file)(error))
        }
        _ => Ok(()),
    }
}

/// Copies the file unless its size and time of change are the same already.
fn copy_changed(wanted: &Wanted) -> Result<()> {
    let Wanted { from, to } = wanted;
    let source = fs::metadata(from).map_err(Error::file("cannot read", from))?;
    let is_current = fs::metadata(to).is_ok_and(|target| is_same_version(&source, &target));
    if is_current {
        return Ok(());
    }

    if let Some(folder) = to.parent() {
        fs::create_dir_all(folder).map_err(Error::file("cannot make", folder))?;
    }
    fs::copy(from, to).map_err(Error::file("cannot copy to", to))?;
    keep_times(&source, to).map_err(Error::file("cannot date", to))
}

fn is_same_version(source: &Metadata, target: &Metadata) -> bool {
    let (Ok(made), Ok(copied)) = (source.modified(), target.modified()) else {
        return false;
    };
    let apart = made
        .duration_since(copied)
        .unwrap_or_else(|earlier| earlier.duration());
    source.len() == target.len() && apart < TIME_ROUNDING
}

fn keep_times(source: &Metadata, to: &Path) -> std::io::Result<()> {
    let times = FileTimes::new()
        .set_accessed(source.accessed()?)
        .set_modified(source.modified()?);
    open_for_times(to)?.set_times(times)
}

/// Opens a file to date it, which a read-only one allows too.
#[cfg(windows)]
fn open_for_times(file: &Path) -> std::io::Result<File> {
    use std::os::windows::fs::OpenOptionsExt;

    const FILE_WRITE_ATTRIBUTES: u32 = 0x100;
    File::options()
        .access_mode(FILE_WRITE_ATTRIBUTES)
        .open(file)
}

#[cfg(not(windows))]
fn open_for_times(file: &Path) -> std::io::Result<File> {
    File::open(file)
}
