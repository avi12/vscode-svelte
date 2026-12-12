//! Hands the extension over to another `dev`: after an edit of this program's sources, or of a
//! library it links, it builds itself anew while the running one keeps the loop; after an upgrade
//! of the installed vscode-svelte, that one's command line takes over. VS Code and its open pages
//! take no part.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU32, Ordering};

use vscode_sources::WEB_FLAG;

use crate::command::{Options, EXTENSIONS_DIRECTORY};
use crate::support::error::{Error, Result};
use crate::support::framework;

const PACKAGE: &str = env!("CARGO_PKG_NAME");
/// A package's command line, from its folder, and the command that develops.
const LAUNCH_SCRIPT: &str = "src/launch.mjs";
/// The same, in a checkout, which has not compiled it.
const LAUNCH_SOURCE: &str = "src/launch.ts";
const DEVELOP: &str = "dev";
const NODE_OPTIONS: &str = "NODE_OPTIONS";
/// The module the command line has every Node it starts import.
const TYPES_HOOK: &str = "register-typescript.";
/// The environment variable that names the file a successor writes its own successor to, so the
/// first `dev` starts every later one and no process waits on another in a growing chain.
const HANDOVER_ENV: &str = "VSCODE_DEV_HANDOVER";
const BUILD_TAG: &str = "build";
const PACKAGE_TAG: &str = "package";
/// Between a handover's tag and its path, which may hold spaces but no line break.
const SEPARATOR: char = '\n';
/// Counts the handovers, so each has its own file: one process hands over once, but the tests run
/// several.
static HANDOVERS: AtomicU32 = AtomicU32::new(0);

mod rebuild;

pub(in crate::session) use rebuild::build;

/// Who takes over.
#[derive(Debug, Clone)]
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
        .filter(|option| !option.contains(TYPES_HOOK))
        .collect();
    kept.join(" ")
}

/// The command line of the vscode-svelte in `folder`, developing what this one does.
fn package_command(folder: &Path, options: &Options) -> Command {
    let mut command = framework::node();
    let published = folder.join(LAUNCH_SCRIPT);
    let launch = if published.is_file() {
        published
    } else {
        folder.join(LAUNCH_SOURCE)
    };
    command
        .arg(launch)
        .arg(DEVELOP)
        .arg(EXTENSIONS_DIRECTORY)
        .arg(&options.extensions_directory)
        .current_dir(&options.root);
    if options.is_web {
        command.arg(WEB_FLAG);
    }
    if let Ok(found) = std::env::var(NODE_OPTIONS) {
        command.env(NODE_OPTIONS, without_hook(&found));
    }
    command
}

impl Successor {
    fn encode(&self) -> String {
        let (tag, path) = match self {
            Self::Build(program) => (BUILD_TAG, program),
            Self::Package(folder) => (PACKAGE_TAG, folder),
        };
        format!("{tag}{SEPARATOR}{}", path.display())
    }

    fn decode(text: &str) -> Option<Self> {
        let (tag, path) = text.split_once(SEPARATOR)?;
        let path = PathBuf::from(path);
        match tag {
            BUILD_TAG => Some(Self::Build(path)),
            PACKAGE_TAG => Some(Self::Package(path)),
            _ => None,
        }
    }
}

/// Hands `successor` over: a `dev` that a first one started writes it to that one's handover file
/// and ends, so the first starts it; the first runs each successor on this terminal in turn.
pub(in crate::session) fn run(successor: &Successor, options: &Options) -> Result<()> {
    if let Some(file) = std::env::var_os(HANDOVER_ENV) {
        return std::fs::write(file, successor.encode())
            .map_err(Error::context("cannot hand the new vscode-dev over"));
    }
    let count = HANDOVERS.fetch_add(1, Ordering::Relaxed);
    let handover = std::env::temp_dir().join(format!(
        "vscode-dev-handover-{}-{count}",
        std::process::id()
    ));
    let mut next = Some(successor.clone());
    while let Some(successor) = next.take() {
        remove_handover(&handover);
        start(&successor, options, &handover)?;
        // No file means the successor ended without another to start, which is how a session ends
        next = std::fs::read_to_string(&handover)
            .ok()
            .and_then(|text| Successor::decode(&text));
    }
    remove_handover(&handover);
    Ok(())
}

/// Removes the handover file. It is absent before the first successor and after the last, and a
/// stray one in the temporary folder costs nothing, so a failure to remove it is not an error.
fn remove_handover(handover: &Path) {
    if let Err(error) = std::fs::remove_file(handover) {
        debug_assert!(
            error.kind() == std::io::ErrorKind::NotFound,
            "cannot remove the handover file: {error}"
        );
    }
}

/// Runs `successor` on this terminal until it ends: a new build with the arguments this one was
/// given.
fn start(successor: &Successor, options: &Options, handover: &Path) -> Result<()> {
    let mut command = match successor {
        Successor::Build(program) => {
            let arguments: Vec<OsString> = std::env::args_os().skip(1).collect();
            let mut command = framework::background(program);
            command.args(arguments);
            command
        }
        Successor::Package(folder) => package_command(folder, options),
    };
    command.env(HANDOVER_ENV, handover);
    let status = command
        .status()
        .map_err(Error::context("cannot start the new vscode-dev"))?;
    status.success().then_some(()).ok_or(Error::Failed(PACKAGE))
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;
    use crate::command::Mode;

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
            extensions_directory: PathBuf::from("installed"),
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
    fn a_successor_survives_the_handover_file() {
        for successor in [
            Successor::Build(PathBuf::from("C:/target/release/vscode-dev.exe")),
            Successor::Package(PathBuf::from("/home/dev/node_modules/vscode-svelte")),
        ] {
            let decoded = Successor::decode(&successor.encode()).map(|back| back.encode());
            assert_eq!(decoded, Some(successor.encode()));
        }
        assert!(Successor::decode(&format!("other{SEPARATOR}/x")).is_none());
    }

    #[test]
    fn a_started_successor_hands_its_own_over_instead_of_waiting_on_it() -> Result<()> {
        let folder = tempfile::tempdir().map_err(Error::context("no folder"))?;
        let launch = folder.path().join(LAUNCH_SCRIPT);
        fs::create_dir_all(folder.path().join("src")).unwrap();
        // The first successor hands a second over by the file; the second records that it ran
        let script = "import { writeFileSync, existsSync } from 'node:fs';\n\
             if (existsSync('first')) { writeFileSync('second', String(process.ppid)); }\n\
             else { writeFileSync('first', String(process.ppid));\n\
             writeFileSync(process.env.VSCODE_DEV_HANDOVER, 'package\\n' + process.cwd()); }";
        fs::write(launch, script).unwrap();
        let options = Options {
            mode: Mode::Develop,
            root: folder.path().to_path_buf(),
            extensions_directory: PathBuf::from("installed"),
            entrypoints: None,
            is_web: false,
            consent: crate::install::Consent::Withheld,
        };
        run(&Successor::Package(folder.path().to_path_buf()), &options)?;
        let first = fs::read_to_string(folder.path().join("first")).unwrap();
        let second = fs::read_to_string(folder.path().join("second")).unwrap();
        // Both are children of this process: no chain
        assert_eq!(first, second);
        Ok(())
    }

    #[test]
    fn drops_the_hook_the_old_command_line_added() {
        let options = "--max-old-space-size=64 --import=file:///old/src/register-typescript.mjs";
        assert_eq!(without_hook(options), "--max-old-space-size=64");
    }
}
