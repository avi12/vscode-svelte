//! The command line.

use std::ffi::{OsStr, OsString};
use std::iter::Peekable;
use std::path::{Path, PathBuf};

use vscode_sources::{MANIFEST_FILE, WEB_FLAG};

use crate::check::Kind;
use crate::install::Consent;
use crate::support::error::{Error, Result};
use crate::support::framework;

const START: &str = "start";
const INSTALL: &str = "install";
const CHECK: &str = "check";
const COMPILE: &str = "compile";
const COMPILE_RUNTIME: &str = "runtime";
const CLEAN_FLAG: &str = "--clean";
const SYNC: &str = "sync";
const SYNC_I18N: &str = "i18n";
const GEN: &str = "gen";
const GEN_API: &str = "api";
const CHECK_FLAG: &str = "--check";
pub(crate) const EXTENSIONS_DIRECTORY: &str = "--extensions-dir";
const ENTRYPOINTS: &str = "--entrypoints";
/// Consents to listing the extension in VS Code's `argv.json`, which a restart reads.
const ENABLE_PROPOSED_API: &str = "--enable-proposed-api";
const EXAMPLES: &str = "examples";
const SETUP_SCRIPT: &str = "scripts/start.ts";
const HOME_VARIABLE: &str = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
const INSTALLED_EXTENSIONS: [&str; 2] = [".vscode", "extensions"];

/// What the program does.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Mode {
    /// Develops the extension until the process ends.
    #[default]
    Develop,
    /// Points the installed copy at the sources once, and ends.
    Install,
    /// Prints what is wrong with the extension, and ends.
    Check(Kind),
    /// Writes `package.nls*.json` from the catalogs and `%key%` into the manifest, and ends.
    SyncI18n,
    /// Writes the runtime's `.cjs` files beside its `.ts` modules, or with `--clean` removes them,
    /// and ends.
    CompileRuntime(CompileRuntime),
    /// Generates the tables of the VS Code API surface into the current folder, and ends.
    GenApi(vscode_api::Mode),
}

/// What `compile runtime` does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CompileRuntime {
    Write,
    Clean,
}

/// What the dev loop works on.
pub(crate) struct Options {
    pub(crate) mode: Mode,
    /// The extension folder.
    pub(crate) root: PathBuf,
    /// The folder of the installed extensions.
    pub(crate) extensions_directory: PathBuf,
    /// The entrypoints folder a check looks into.
    pub(crate) entrypoints: Option<PathBuf>,
    /// Whether to develop for a web extension host, which installs nothing.
    pub(crate) is_web: bool,
    /// Whether the user agreed to have `argv.json` list the extension for its proposed APIs.
    pub(crate) consent: Consent,
}

#[derive(Debug, Default, PartialEq, Eq)]
struct Given {
    mode: Mode,
    /// The example or folder `start` names.
    target: Option<OsString>,
    extensions_directory: Option<OsString>,
    entrypoints: Option<OsString>,
    is_web: bool,
    consent: Consent,
}

/// The word before the options that says to do something other than develop.
#[derive(Debug, Clone, Copy)]
enum Subcommand {
    Install,
    Compile,
    Gen,
    Check,
    Sync,
}

impl Subcommand {
    fn named(word: &OsString) -> Option<Self> {
        match word.to_str()? {
            INSTALL => Some(Self::Install),
            COMPILE => Some(Self::Compile),
            GEN => Some(Self::Gen),
            CHECK => Some(Self::Check),
            SYNC => Some(Self::Sync),
            _ => None,
        }
    }

    /// The mode it asks for, with the words that belong to it taken from `arguments`.
    fn mode(self, arguments: &mut Peekable<impl Iterator<Item = OsString>>) -> Result<Mode> {
        match self {
            Self::Install => Ok(Mode::Install),
            Self::Compile => {
                arguments
                    .next_if(|name| name == COMPILE_RUNTIME)
                    .ok_or(Error::Usage)?;
                let is_clean = arguments.next_if(|flag| flag == CLEAN_FLAG).is_some();
                Ok(Mode::CompileRuntime(if is_clean {
                    CompileRuntime::Clean
                } else {
                    CompileRuntime::Write
                }))
            }
            Self::Gen => {
                arguments
                    .next_if(|name| name == GEN_API)
                    .ok_or(Error::Usage)?;
                let is_check = arguments.next_if(|flag| flag == CHECK_FLAG).is_some();
                Ok(Mode::GenApi(if is_check {
                    vscode_api::Mode::Check
                } else {
                    vscode_api::Mode::Write
                }))
            }
            Self::Sync => {
                arguments
                    .next_if(|name| name == SYNC_I18N)
                    .ok_or(Error::Usage)?;
                Ok(Mode::SyncI18n)
            }
            Self::Check => {
                let name = arguments.next().ok_or(Error::Usage)?;
                let kind = name.to_str().and_then(Kind::named).ok_or(Error::Usage)?;
                Ok(Mode::Check(kind))
            }
        }
    }
}

/// An option, which only some modes take.
#[derive(Debug, Clone, Copy)]
enum Flag {
    ExtensionsDirectory,
    EnableProposedApi,
    Web,
    Entrypoints,
}

impl Flag {
    fn taken_by(mode: Mode, argument: &OsStr) -> Option<Self> {
        let is_installing = matches!(mode, Mode::Install | Mode::Develop);
        let is_developing = matches!(mode, Mode::Develop);
        let is_checking = matches!(mode, Mode::Check(_));
        match argument.to_str()? {
            EXTENSIONS_DIRECTORY => Some(Self::ExtensionsDirectory),
            ENABLE_PROPOSED_API if is_installing => Some(Self::EnableProposedApi),
            WEB_FLAG if is_developing => Some(Self::Web),
            ENTRYPOINTS if is_checking => Some(Self::Entrypoints),
            _ => None,
        }
    }
}

fn given(arguments: impl IntoIterator<Item = OsString>) -> Result<Given> {
    let mut given = Given::default();
    let mut arguments = arguments.into_iter().peekable();
    let is_start = arguments.next_if(|first| first == START).is_some();
    let subcommand = arguments
        .peek()
        .and_then(Subcommand::named)
        .filter(|_| !is_start);
    if let Some(found) = subcommand {
        arguments.next();
        given.mode = found.mode(&mut arguments)?;
    }
    while let Some(argument) = arguments.next() {
        match Flag::taken_by(given.mode, &argument) {
            Some(Flag::ExtensionsDirectory) => {
                given.extensions_directory = Some(arguments.next().ok_or(Error::Usage)?);
            }
            Some(Flag::EnableProposedApi) => given.consent = Consent::Given,
            Some(Flag::Web) => given.is_web = true,
            Some(Flag::Entrypoints) => {
                given.entrypoints = Some(arguments.next().ok_or(Error::Usage)?);
            }
            None => {
                let is_option = argument.to_str().is_some_and(|text| text.starts_with('-'));
                let is_expected = is_start && !is_option && given.target.is_none();
                if !is_expected {
                    return Err(Error::Usage);
                }
                given.target = Some(argument);
            }
        }
    }
    let is_missing_target = is_start && given.target.is_none();
    if is_missing_target {
        return Err(Error::Usage);
    }
    Ok(given)
}

fn absolute(path: &Path) -> Result<PathBuf> {
    std::path::absolute(path).map_err(Error::context("cannot make a path absolute"))
}

/// An example's folder when `target` names one, else the folder it names.
fn extension_folder(target: &OsStr) -> Result<PathBuf> {
    let example = framework::folder().join(EXAMPLES).join(target);
    if example.join(MANIFEST_FILE).is_file() {
        return Ok(example);
    }
    absolute(Path::new(target))
}

fn default_extensions_directory() -> Result<PathBuf> {
    let home = std::env::var_os(HOME_VARIABLE).ok_or(Error::Usage)?;
    let mut folder = PathBuf::from(home);
    folder.extend(INSTALLED_EXTENSIONS);
    Ok(folder)
}

/// Installs the dependencies and the extension, which `start` does once before serving.
fn set_up(options: &Options) -> Result<()> {
    let status = framework::node()
        .arg(framework::folder().join(SETUP_SCRIPT))
        .arg(&options.root)
        .arg(EXTENSIONS_DIRECTORY)
        .arg(&options.extensions_directory)
        .current_dir(framework::folder())
        .status()
        .map_err(Error::context(framework::CANNOT_START_NODE))?;
    status
        .success()
        .then_some(())
        .ok_or(Error::Failed("the setup"))
}

/// What the arguments ask for, with `start`'s setup done.
pub(crate) fn parse(arguments: impl IntoIterator<Item = OsString>) -> Result<Options> {
    let given = given(arguments)?;
    let extensions_directory = match given.extensions_directory {
        Some(folder) => absolute(Path::new(&folder))?,
        None => default_extensions_directory()?,
    };
    let root = match &given.target {
        Some(target) => extension_folder(target)?,
        None => {
            std::env::current_dir().map_err(Error::context("cannot read the current folder"))?
        }
    };
    let entrypoints = given.entrypoints.map(|folder| root.join(folder));
    let options = Options {
        mode: given.mode,
        root,
        extensions_directory,
        entrypoints,
        is_web: given.is_web,
        consent: given.consent,
    };
    // The setup installs into VS Code, which a web extension host takes nothing from
    let is_set_up_wanted = given.target.is_some() && !options.is_web;
    if is_set_up_wanted {
        set_up(&options)?;
    }
    let is_manifest_needed = !matches!(options.mode, Mode::CompileRuntime(_));
    let is_manifest_missing = is_manifest_needed && !options.root.join(MANIFEST_FILE).is_file();
    if is_manifest_missing {
        return Err(Error::NoManifest(options.root));
    }
    Ok(options)
}

#[cfg(test)]
mod tests {
    use std::ffi::OsString;

    use crate::check::Kind;
    use crate::command::{given, CompileRuntime, Given, Mode};
    use crate::install::Consent;

    fn parsed(arguments: &[&str]) -> Option<Given> {
        given(arguments.iter().map(OsString::from)).ok()
    }

    #[test]
    fn compile_runtime_writes_or_cleans() {
        let mode = |arguments: &[&str]| parsed(arguments).map(|found| found.mode);
        let write = Some(Mode::CompileRuntime(CompileRuntime::Write));
        assert_eq!(mode(&["compile", "runtime"]), write);
        let clean = Some(Mode::CompileRuntime(CompileRuntime::Clean));
        assert_eq!(mode(&["compile", "runtime", "--clean"]), clean);
        assert_eq!(mode(&["compile"]), None);
    }

    #[test]
    fn start_takes_one_target_and_anything_unknown_is_refused() {
        let found = parsed(&["start", "ui-kit", "--extensions-dir", "x"]);
        let expected = Given {
            mode: Mode::Develop,
            target: Some("ui-kit".into()),
            extensions_directory: Some("x".into()),
            entrypoints: None,
            is_web: false,
            consent: Consent::Withheld,
        };
        assert_eq!(found, Some(expected));
        let web = Given {
            is_web: true,
            ..Given::default()
        };
        assert_eq!(parsed(&["--web"]), Some(web));
        assert_eq!(parsed(&[]), Some(Given::default()));
        let install = Given {
            mode: Mode::Install,
            ..Given::default()
        };
        assert_eq!(parsed(&["install"]), Some(install));
        // Consent is asked for by name, on the commands that install, and by no other
        let consented = Given {
            mode: Mode::Install,
            consent: Consent::Given,
            ..Given::default()
        };
        assert_eq!(
            parsed(&["install", "--enable-proposed-api"]),
            Some(consented)
        );
        assert_eq!(
            parsed(&["check", "manifest", "--enable-proposed-api"]),
            None
        );
        let check = Given {
            mode: Mode::Check(Kind::I18n),
            ..Given::default()
        };
        assert_eq!(parsed(&["check", "i18n"]), Some(check));
        let sync = Given {
            mode: Mode::SyncI18n,
            ..Given::default()
        };
        assert_eq!(parsed(&["sync", "i18n"]), Some(sync));
        assert_eq!(parsed(&["sync"]), None);
        let entries = Given {
            mode: Mode::Check(Kind::Entries),
            entrypoints: Some("e".into()),
            ..Given::default()
        };
        assert_eq!(
            parsed(&["check", "entries", "--entrypoints", "e"]),
            Some(entries)
        );
        let refused: [&[&str]; 8] = [
            &["check"],
            &["check", "all"],
            &["install", "ui-kit"],
            &["deploy"],
            &["--unknown"],
            &["start"],
            &["start", "a", "b"],
            &["--extensions-dir"],
        ];
        assert!(refused
            .into_iter()
            .all(|arguments| parsed(arguments).is_none()));
    }
}
