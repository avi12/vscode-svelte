//! Hands the extension over to another `dev`: after an edit of this program's sources, or of a
//! library it links, it builds itself anew while the running one keeps the loop; after an upgrade
//! of the installed vscode-svelte, that one's command line takes over. VS Code and its open pages
//! take no part.

use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::UNIX_EPOCH;

use vscode_sources::WEB_FLAG;
use xxhash_rust::xxh3::Xxh3;

use crate::command::{Options, EXTENSIONS_DIR};
use crate::support::error::{Error, Result};
use crate::support::framework::{self, BUILD_OUTPUT, TOOLING_FOLDER};
use crate::watching::contents::{files_under, hash};

const PACKAGE: &str = env!("CARGO_PKG_NAME");
/// Where a release build puts its programs, in the build folder.
const PROFILE_FOLDER: &str = "release";
/// Where cargo links a program before it copies it beside.
const LINK_FOLDER: &str = "deps";
/// What a running program is renamed to, so the build can write its name again.
const REPLACED_EXTENSION: &str = "replaced";
/// A package's command line, from its folder, and the command that develops.
const LAUNCH_SCRIPT: &str = "src/launch.mjs";
const DEVELOP: &str = "dev";
const NODE_OPTIONS: &str = "NODE_OPTIONS";
/// The module the command line has every Node it starts import.
const TYPES_HOOK: &str = "register-typescript.mjs";

/// The folder, from the workspace's, of the peer repository whose crates the workspace links by path.
const PEER_TOOLING: &str = "../../intellij-svelte/tooling";
const CRATES_FOLDER: &str = "crates";
/// The files of a workspace folder that decide what its crates build to.
const WORKSPACE_FILES: [&str; 2] = ["Cargo.toml", "Cargo.lock"];
/// What a crate's file must end with to decide what it builds to.
const INPUT_EXTENSIONS: [&str; 3] = ["rs", "toml", "lock"];
/// Beside a built program: what its inputs and the program itself were when it was built.
const STAMP_EXTENSION: &str = "inputs";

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

/// Has `cargo` write `program` anew, renaming first what a running one would lock; a failed build
/// gets the old names back.
fn rebuild(program: PathBuf, cargo: impl FnOnce() -> bool) -> Result<Option<PathBuf>> {
    clear_replaced(&program);
    let mut renamed = Vec::new();
    if cfg!(windows) {
        for name in names(&program) {
            let aside = name.with_extension(format!("{}-{REPLACED_EXTENSION}", std::process::id()));
            fs::rename(&name, &aside).map_err(Error::on("cannot rename", &name))?;
            renamed.push((name, aside));
        }
    }
    if cargo() && program.is_file() {
        return Ok(Some(program));
    }
    for (name, aside) in renamed {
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
    cargo: impl FnOnce() -> bool,
) -> Result<Option<PathBuf>> {
    let stamped = fs::read_to_string(stamp_file(&program)).ok();
    if stamped.is_some() && stamped == stamp(&program, inputs) {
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

/// Who takes over.
#[derive(Debug)]
pub(in crate::session) enum Successor {
    /// This program, built anew.
    Build(PathBuf),
    /// The vscode-svelte in this folder.
    Package(PathBuf),
}

/// What `NODE_OPTIONS` says besides the hook the running command line added, whose file an upgrade
/// may have removed.
fn without_hook(options: &str) -> String {
    let kept: Vec<&str> = options
        .split_whitespace()
        .filter(|option| !option.ends_with(TYPES_HOOK))
        .collect();
    kept.join(" ")
}

/// The command line of the vscode-svelte in `folder`, developing what this one does.
fn package_command(folder: &Path, options: &Options) -> Command {
    let mut command = framework::node();
    command
        .arg(folder.join(LAUNCH_SCRIPT))
        .arg(DEVELOP)
        .arg(EXTENSIONS_DIR)
        .arg(&options.extensions_dir)
        .current_dir(&options.root);
    if options.is_web {
        command.arg(WEB_FLAG);
    }
    if let Ok(found) = std::env::var(NODE_OPTIONS) {
        command.env(NODE_OPTIONS, without_hook(&found));
    }
    command
}

/// Runs `successor` on this terminal until it ends: a new build with the arguments this one was
/// given.
pub(in crate::session) fn run(successor: &Successor, options: &Options) -> Result<()> {
    let mut command = match successor {
        Successor::Build(program) => {
            let arguments: Vec<OsString> = std::env::args_os().skip(1).collect();
            let mut command = framework::background(program);
            command.args(arguments);
            command
        }
        Successor::Package(folder) => package_command(folder, options),
    };
    let status = command
        .status()
        .map_err(Error::context("cannot start the new vscode-dev"))?;
    status.success().then_some(()).ok_or(Error::Failed(PACKAGE))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::command::Mode;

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
    fn runs_the_command_line_of_the_upgraded_package() -> Result<()> {
        let folder = tempfile::tempdir().map_err(Error::context("no folder"))?;
        let script = "require('node:fs').writeFileSync('ran', process.argv.slice(2).join(' '))";
        let launch = folder.path().join(LAUNCH_SCRIPT);
        fs::create_dir_all(folder.path().join("src")).unwrap();
        // A `.mjs` has no `require` of its own
        let source = format!(
            "import {{ createRequire }} from 'node:module';\n\
             const require = createRequire(import.meta.url);\n{script};"
        );
        fs::write(launch, source).unwrap();
        let options = Options {
            mode: Mode::Develop,
            root: folder.path().to_path_buf(),
            extensions_dir: PathBuf::from("installed"),
            entrypoints: None,
            is_web: true,
            consent: crate::install::Consent::Withheld,
        };
        run(&Successor::Package(folder.path().to_path_buf()), &options)?;
        let ran = fs::read_to_string(folder.path().join("ran")).unwrap();
        assert_eq!(ran, "dev --extensions-dir installed --web");
        Ok(())
    }

    #[test]
    fn drops_the_hook_the_old_command_line_added() {
        let options = "--max-old-space-size=64 --import=file:///old/src/register-typescript.mjs";
        assert_eq!(without_hook(options), "--max-old-space-size=64");
    }

    #[test]
    fn keeps_the_old_program_when_the_build_fails() {
        let program = program("failed");
        fs::write(&program, "old").unwrap();
        assert_eq!(rebuild(program.clone(), || false).unwrap(), None);
        assert_eq!(fs::read_to_string(&program).unwrap(), "old");
        fs::remove_dir_all(program.parent().unwrap()).unwrap();
    }
}
