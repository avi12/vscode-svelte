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
const REGISTRY_FLAG: &str = "--registry";
const SKIP_DUPLICATE_FLAG: &str = "--skip-duplicate";
/// What `ovsx publish` shares with `vsce publish`; the rest of the arguments are `vsce`'s own.
const OVSX_SHARED_FLAGS: [&str; 2] = [PRE_RELEASE_FLAG, SKIP_DUPLICATE_FLAG];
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

/// Where `publish` sends the VSIX.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Registry {
    Marketplace,
    OpenVsx,
    Both,
}

impl Registry {
    fn parse(name: &str) -> Option<Self> {
        match name {
            "marketplace" => Some(Self::Marketplace),
            "openvsx" => Some(Self::OpenVsx),
            "both" => Some(Self::Both),
            _ => None,
        }
    }

    const fn tools(self) -> &'static [Tool] {
        match self {
            Self::Marketplace => &[Tool::Vsce],
            Self::OpenVsx => &[Tool::Ovsx],
            Self::Both => &[Tool::Vsce, Tool::Ovsx],
        }
    }
}

/// The program that publishes: the Marketplace's `vsce`, or Open VSX's `ovsx`.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub(super) enum Tool {
    Vsce,
    Ovsx,
}

/// One registry's run on a VSIX: `tool` with `before`, the VSIX, and `after`.
#[derive(Debug, Serialize, PartialEq, Eq)]
pub(super) struct Publish {
    tool: Tool,
    before: Vec<String>,
    after: Vec<String>,
}

/// One VSIX, for `target` (none: the one of the machine), and where it goes.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) struct Release {
    target: Option<String>,
    package_arguments: Vec<String>,
    plugin_arguments: Vec<String>,
    publishes: Vec<Publish>,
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
    /// One VSIX per target, in order, each published to each registry in order. The token of
    /// `ovsx` is `OVSX_PAT`, which it reads itself; `is_open_vsx_token_needed` says so for a check
    /// before anything is packaged.
    Release {
        is_open_vsx_token_needed: bool,
        releases: Vec<Release>,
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

/// The values after `--target`/`-t`, up to the next flag, and `arguments` without them.
fn take_targets(arguments: &[String]) -> (Vec<String>, Vec<String>) {
    let mut rest = Vec::new();
    let mut targets = Vec::new();
    let mut is_listing = false;
    for argument in arguments {
        let is_value_of_target = is_listing && !argument.starts_with('-');
        if let Some((flag, joined)) = argument.split_once('=') {
            is_listing = false;
            if TARGET_FLAGS.contains(&flag) {
                targets.push(joined.to_owned());
                continue;
            }
        } else if TARGET_FLAGS.contains(&argument.as_str()) {
            is_listing = true;
            continue;
        } else if is_value_of_target {
            targets.push(argument.clone());
            continue;
        } else {
            is_listing = false;
        }
        rest.push(argument.clone());
    }
    (rest, targets)
}

fn release(
    registry: Registry,
    target: Option<String>,
    rest: &[String],
    plugins: &[PathBuf],
) -> Release {
    let mut package_arguments = words(&[Kind::Package.command(), NO_DEPENDENCIES]);
    if let Some(target) = &target {
        package_arguments.extend([TARGET_FLAG.to_owned(), target.clone()]);
    }
    package_arguments.extend(
        rest.iter()
            .filter(|flag| *flag == PRE_RELEASE_FLAG)
            .cloned(),
    );
    package_arguments.push(OUT_FLAG.to_owned());
    let publishes = registry
        .tools()
        .iter()
        .map(|tool| match tool {
            Tool::Vsce => Publish {
                tool: *tool,
                before: words(&[Kind::Publish.command(), NO_DEPENDENCIES, PACKAGE_PATH_FLAG]),
                after: rest.to_vec(),
            },
            Tool::Ovsx => Publish {
                tool: *tool,
                before: words(&[Kind::Publish.command()]),
                after: rest
                    .iter()
                    .filter(|flag| OVSX_SHARED_FLAGS.contains(&flag.as_str()))
                    .cloned()
                    .collect(),
            },
        })
        .collect();
    Release {
        target,
        package_arguments,
        plugin_arguments: plugin_arguments(plugins),
        publishes,
    }
}

/// `publish` with `--registry` or several `--target`s: a VSIX per target, for each registry.
fn plan_releases(
    registry: Registry,
    targets: Vec<String>,
    rest: &[String],
    plugins: &[PathBuf],
) -> Plan {
    let targets: Vec<Option<String>> = if targets.is_empty() {
        vec![None]
    } else {
        targets.into_iter().map(Some).collect()
    };
    Plan::Release {
        is_open_vsx_token_needed: registry.tools().contains(&Tool::Ovsx),
        releases: targets
            .into_iter()
            .map(|target| release(registry, target, rest, plugins))
            .collect(),
    }
}

/// What to run for `kind`; `publish` also reads `--registry <marketplace|openvsx|both>` and
/// `--target <target>...` from the arguments.
pub(super) fn plan(kind: Kind, request: &Request) -> Result<Plan, UnknownRegistry> {
    let mut given = request.vsce_arguments.clone();
    let is_publish = kind == Kind::Publish;
    if is_publish {
        let (rest, name) = take_flag(&given, &[REGISTRY_FLAG]);
        let registry = match name.as_deref() {
            None => Registry::Marketplace,
            Some(name) => Registry::parse(name).ok_or_else(|| UnknownRegistry(name.to_owned()))?,
        };
        let (rest_without_targets, targets) = take_targets(&rest);
        let is_release = registry != Registry::Marketplace || targets.len() > 1;
        if is_release {
            return Ok(plan_releases(
                registry,
                targets,
                &rest_without_targets,
                &request.plugins,
            ));
        }
        given = rest;
    }
    Ok(plan_one(kind, &given, request))
}

/// The registry named after `--registry` is none of `marketplace`, `openvsx` and `both`.
#[derive(Debug, thiserror::Error)]
#[error("Unknown registry {0}: use marketplace, openvsx or both")]
pub(crate) struct UnknownRegistry(String);

fn plan_one(kind: Kind, given: &[String], request: &Request) -> Plan {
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
