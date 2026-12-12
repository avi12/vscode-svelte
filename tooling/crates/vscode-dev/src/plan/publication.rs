//! The `vsce` runs of `package` and `publish`, and what the TypeScript server plugins add to the
//! VSIX in between.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use vscode_sources::normalize;

/// The build bundles the dependencies, or copies them beside the bundles, so `vsce` has none to
/// collect.
const NO_DEPENDENCIES: &str = "--no-dependencies";
const OUT_FLAGS: [&str; 2] = ["--out", "-o"];
/// What only packaging takes: `vsce publish` refuses it with a package already made.
const TARGET_FLAGS: [&str; 2] = ["--target", "-t"];
const TARGET_FLAG: &str = "--target";
const PRE_RELEASE_FLAG: &str = "--pre-release";
const PACKAGE_PATH_FLAG: &str = "--packagePath";
const OUT_FLAG: &str = "--out";
const VSIX_EXTENSION: &str = ".vsix";
/// The folder of a VSIX that holds the extension's files, and the files of a built plugin's
/// folder that ship.
const EXTENSION_FOLDER: &str = "extension";
const NODE_MODULES: &str = "node_modules";
const PLUGIN_FILES: [&str; 2] = ["index.js", "package.json"];

/// Which `vsce` command the user asked for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Kind {
    Package,
    Publish,
}

impl Kind {
    const fn command(self) -> &'static str {
        match self {
            Self::Package => "package",
            Self::Publish => "publish",
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Request {
    /// The extension folder.
    root: PathBuf,
    /// Passed on to `vsce` as they are.
    vsce_arguments: Vec<String>,
    /// The `index.js` of each TypeScript server plugin the build made.
    plugins: Vec<PathBuf>,
}

/// What to run, and where.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(
    tag = "mode",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub(super) enum Plan {
    /// One `vsce` run with these arguments.
    Direct { args: Vec<String> },
    /// Packages into a folder of its own with `package_arguments`, which end in `--out` for that folder, adds the
    /// plugins with `plugin_arguments`, and copies the VSIX to `destination`.
    Package {
        package_arguments: Vec<String>,
        plugin_arguments: Vec<String>,
        destination: Destination,
    },
    /// Packages and adds the plugins as above, then runs `vsce` with `before`, the VSIX, and
    /// `after`.
    Publish {
        package_arguments: Vec<String>,
        plugin_arguments: Vec<String>,
        before: Vec<String>,
        after: Vec<String>,
    },
}

/// Where the packaged VSIX goes: the file itself, or the folder that gets one named as it was made.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) struct Destination {
    path: PathBuf,
    is_file: bool,
}

/// `arguments` without each of `flags` and its value, and the last value given.
fn take_flag(arguments: &[String], flags: &[&str]) -> (Vec<String>, Option<String>) {
    let mut rest = Vec::new();
    let mut value = None;
    let mut remaining = arguments.iter();
    while let Some(argument) = remaining.next() {
        let (flag, joined) = match argument.split_once('=') {
            Some((flag, joined)) => (flag, Some(joined)),
            None => (argument.as_str(), None),
        };
        if !flags.contains(&flag) {
            rest.push(argument.clone());
            continue;
        }
        value = match joined {
            Some(joined) => Some(joined.to_owned()),
            None => remaining.next().cloned(),
        };
    }
    (rest, value)
}

fn words(parts: &[&str]) -> Vec<String> {
    parts.iter().map(|part| (*part).to_owned()).collect()
}

/// A built plugin's files that ship, each followed by its name in a VSIX.
fn plugin_arguments(plugins: &[PathBuf]) -> Vec<String> {
    let mut arguments = Vec::new();
    for entry in plugins {
        let folder = entry.parent().unwrap_or_else(|| Path::new(""));
        let name = folder
            .file_name()
            .map_or_else(String::new, |name| name.to_string_lossy().into_owned());
        for file in PLUGIN_FILES {
            arguments.push(folder.join(file).to_string_lossy().into_owned());
            arguments.push([EXTENSION_FOLDER, NODE_MODULES, &name, file].join("/"));
        }
    }
    arguments
}

pub(super) fn plan(kind: Kind, request: &Request) -> Plan {
    let given = &request.vsce_arguments;
    if request.plugins.is_empty() {
        let mut args = words(&[kind.command(), NO_DEPENDENCIES]);
        args.extend(given.iter().cloned());
        return Plan::Direct { args };
    }
    let plugin_arguments = plugin_arguments(&request.plugins);
    match kind {
        Kind::Package => {
            let (rest, out) = take_flag(given, &OUT_FLAGS);
            let mut package_arguments = words(&[kind.command(), NO_DEPENDENCIES]);
            package_arguments.extend(rest);
            package_arguments.push(OUT_FLAG.to_owned());
            let wanted = normalize(&request.root.join(out.as_deref().unwrap_or(".")));
            let is_file = wanted.to_string_lossy().ends_with(VSIX_EXTENSION);
            Plan::Package {
                package_arguments,
                plugin_arguments,
                destination: Destination {
                    path: wanted,
                    is_file,
                },
            }
        }
        Kind::Publish => {
            let (rest, target) = take_flag(given, &TARGET_FLAGS);
            let mut package_arguments = words(&[Kind::Package.command(), NO_DEPENDENCIES]);
            if let Some(target) = target {
                package_arguments.extend([TARGET_FLAG.to_owned(), target]);
            }
            package_arguments.extend(
                rest.iter()
                    .filter(|flag| *flag == PRE_RELEASE_FLAG)
                    .cloned(),
            );
            package_arguments.push(OUT_FLAG.to_owned());
            Plan::Publish {
                package_arguments,
                plugin_arguments,
                before: words(&[kind.command(), NO_DEPENDENCIES, PACKAGE_PATH_FLAG]),
                after: rest,
            }
        }
    }
}

#[cfg(test)]
mod tests;
