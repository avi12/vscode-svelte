//! Hands the extension over to another `dev`: after an edit of this program's sources, or of a
//! library it links, it builds itself anew while the running one keeps the loop; after an upgrade
//! of the installed vscode-svelte, that one's command line takes over. VS Code and its open pages
//! take no part.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Command;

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

mod rebuild;

pub(in crate::session) use rebuild::build;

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
    fn drops_the_hook_the_old_command_line_added() {
        let options = "--max-old-space-size=64 --import=file:///old/src/register-typescript.mjs";
        assert_eq!(without_hook(options), "--max-old-space-size=64");
    }
}
