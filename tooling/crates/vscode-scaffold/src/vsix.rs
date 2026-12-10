//! `vsix add`: puts files into a VSIX that `vsce` made, such as the TypeScript server plugins,
//! whose `node_modules` folder `vsce package --no-dependencies` leaves out.

use std::ffi::OsString;
use std::fs::File;
use std::io::BufWriter;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use zip::write::SimpleFileOptions;
use zip::{System, ZipArchive, ZipWriter};

use crate::{Error, Result};

const ADD: &str = "add";
/// An added file is read by all and written by its owner.
const ADDED_MODE: u32 = 0o644;

/// A file to add, and its name in the package.
type Addition<'args> = (PathBuf, &'args str);

pub(crate) fn command(arguments: &[OsString]) -> Result<ExitCode> {
    let [action, package, files @ ..] = arguments else {
        return Err(Error::Usage);
    };
    let (pairs, odd) = files.as_chunks::<2>();
    let is_misused = action != ADD || !odd.is_empty();
    if is_misused {
        return Err(Error::Usage);
    }
    let additions = pairs
        .iter()
        .map(|[file, name]| Ok((PathBuf::from(file), name.to_str().ok_or(Error::Usage)?)))
        .collect::<Result<Vec<_>>>()?;
    add(Path::new(package), &additions)?;
    Ok(ExitCode::SUCCESS)
}

/// Rewrites `package` with each file under its name, whole or not at all.
fn add(package: &Path, additions: &[Addition<'_>]) -> Result<()> {
    let mut partial = package.as_os_str().to_owned();
    partial.push(format!(".{}", std::process::id()));
    let partial = PathBuf::from(partial);
    rewrite(package, &partial, additions).inspect_err(|_| {
        // The failure to report is the rewrite's, whatever becomes of its leftover
        drop(std::fs::remove_file(&partial));
    })?;
    std::fs::rename(&partial, package).map_err(Error::file("cannot replace", package))
}

fn rewrite(package: &Path, partial: &Path, additions: &[Addition<'_>]) -> Result<()> {
    let broken =
        |error: zip::result::ZipError| Error::Invalid(format!("{}: {error}", package.display()));
    let source = File::open(package).map_err(Error::file("cannot open", package))?;
    let mut archive = ZipArchive::new(source).map_err(broken)?;
    let target = File::create(partial).map_err(Error::file("cannot make", partial))?;
    let mut next = ZipWriter::new(BufWriter::new(target));
    for i in 0..archive.len() {
        // Copied as compressed, with its time and mode
        let entry = archive.by_index_raw(i).map_err(broken)?;
        next.raw_copy_file(entry).map_err(broken)?;
    }
    // A Unix entry on every system, as `vsce` writes them, so the mode holds wherever it unpacks
    let added = SimpleFileOptions::default()
        .system(System::Unix)
        .unix_permissions(ADDED_MODE);
    for (file, name) in additions {
        let mut content = File::open(file).map_err(Error::file("cannot open", file))?;
        next.start_file(*name, added).map_err(broken)?;
        std::io::copy(&mut content, &mut next).map_err(Error::file("cannot pack", file))?;
    }
    next.finish()
        .map_err(broken)?
        .into_inner()
        .map_err(|error| Error::file("cannot write", partial)(error.into_error()))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};

    use zip::write::SimpleFileOptions;
    use zip::{System, ZipArchive, ZipWriter};

    use crate::vsix::{add, ADDED_MODE};

    const EXECUTABLE_MODE: u32 = 0o755;
    const PERMISSION_BITS: u32 = 0o777;

    #[test]
    fn keeps_what_the_package_holds_and_adds_the_files() {
        let folder = tempfile::tempdir().unwrap();
        let package = folder.path().join("a.vsix");
        let mut zip = ZipWriter::new(std::fs::File::create(&package).unwrap());
        let executable = SimpleFileOptions::default()
            .system(System::Unix)
            .unix_permissions(EXECUTABLE_MODE);
        zip.start_file("extension/run", executable).unwrap();
        zip.write_all(b"kept").unwrap();
        zip.finish().unwrap();
        let file = folder.path().join("index.js");
        std::fs::write(&file, "added").unwrap();

        add(&package, &[(file, "extension/node_modules/p/index.js")]).unwrap();

        let mut archive = ZipArchive::new(std::fs::File::open(&package).unwrap()).unwrap();
        let mut text = |name: &str| {
            let mut content = String::new();
            let mut entry = archive.by_name(name).unwrap();
            entry.read_to_string(&mut content).unwrap();
            (content, entry.unix_mode().unwrap() & PERMISSION_BITS)
        };
        assert_eq!(text("extension/run"), ("kept".to_owned(), EXECUTABLE_MODE));
        assert_eq!(
            text("extension/node_modules/p/index.js"),
            ("added".to_owned(), ADDED_MODE)
        );
        assert_eq!(std::fs::read_dir(folder.path()).unwrap().count(), 2);
    }

    #[test]
    fn a_failure_leaves_the_package_as_it_was() {
        let folder = tempfile::tempdir().unwrap();
        let package = folder.path().join("a.vsix");
        ZipWriter::new(std::fs::File::create(&package).unwrap())
            .finish()
            .unwrap();
        let before = std::fs::read(&package).unwrap();
        let missing = folder.path().join("none");
        assert!(add(&package, &[(missing, "x")]).is_err());
        assert_eq!(std::fs::read(&package).unwrap(), before);
        assert_eq!(std::fs::read_dir(folder.path()).unwrap().count(), 1);
    }
}
