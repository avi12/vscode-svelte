//! `pack`: a dry run of the npm tarball that proves it holds what a published install needs, and
//! nothing that would run at install time or ship test code.

use std::collections::{BTreeMap, HashSet};
use std::ffi::OsString;
use std::path::Path;
use std::process::{Command, ExitCode};

use serde::Deserialize;
use serde_json::{Map, Value};

use crate::release::bin_modules;
use crate::{read, Error, Result};

/// Scripts that run at install, which none may: the binaries are fetched the first time they are needed.
const INSTALL_SCRIPTS: [&str; 3] = ["preinstall", "install", "postinstall"];
const REQUIRED: [&str; 16] = [
    "scripts/install-binaries.mjs",
    "src/launch.mjs",
    "src/typescript-hook.mjs",
    "src/register-typescript.mjs",
    "src/latest-syntax.mjs",
    "src/svelte-syntax.mjs",
    "src/cli.ts",
    "src/runtime/loader.cjs",
    "src/runtime/native/plugins/sidecar.cjs",
    "src/entrypoint/typescript-plugin.ts",
    "src/shared/native/native-binary.ts",
    "src/shared/native/platforms.json",
    // The API tables are committed output: a consumer never needs the generator or @types/vscode
    "src/shared/api/api.ts",
    "src/shared/api/decisions.json",
    "src/shared/api/tables.generated.ts",
    "src/shared/api/types.generated.ts",
];
const TEST_ENDINGS: [&str; 6] = [
    ".test.ts",
    ".test.js",
    ".test.cts",
    ".test.cjs",
    ".test.mts",
    ".test.mjs",
];
const TEST_FOLDER: &str = "src/testing/";
const EXECUTABLE_ENDING: &str = ".exe";
const RUNTIME: &str = "src/runtime";
/// How the stems of declarations and tests end, which are no modules.
const NOT_MODULES: [&str; 2] = [".d", ".test"];
/// How a specifier starts when it names no registry version: pnpm refuses it in a subdependency
/// and npm records no integrity for it.
const UNREGISTERED_SPECIFIERS: [&str; 5] = ["git:", "git+", "github:", "file:", "link:"];
const PACKED_LINE: &str = "packed ";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    #[serde(default)]
    scripts: BTreeMap<String, String>,
    bin: BTreeMap<String, String>,
    #[serde(default)]
    optional_dependencies: BTreeMap<String, String>,
    #[serde(default)]
    dependencies: BTreeMap<String, String>,
    #[serde(default)]
    peer_dependencies: BTreeMap<String, String>,
    exports: Map<String, Value>,
}

/// What `compile runtime` does.
#[derive(Debug, Clone, Copy)]
enum Compile {
    Write,
    Clean,
}

/// Runs this program's `compile runtime` on `folder`.
fn compile_runtime(folder: &Path, folder_variable: &str, compile: Compile) -> Result<()> {
    let program =
        std::env::current_exe().map_err(Error::file("cannot find this program from", folder))?;
    let extra: &[&str] = match compile {
        Compile::Write => &[],
        Compile::Clean => &["--clean"],
    };
    let compiled = Command::new(&program)
        .args(["compile", "runtime"])
        .args(extra)
        .current_dir(folder)
        .env(folder_variable, folder)
        .output()
        .map_err(Error::file("cannot start", &program))?;
    if compiled.status.success() {
        return Ok(());
    }
    let reason = String::from_utf8_lossy(&compiled.stderr);
    Err(Error::Invalid(format!(
        "vscode-dev compile runtime failed: {reason}"
    )))
}

/// The path of a `packed <size> <path>` line.
fn packed_path(line: &str) -> Option<&str> {
    let (_size, path) = line.strip_prefix(PACKED_LINE)?.split_once(' ')?;
    (!path.is_empty()).then_some(path)
}

fn packed_files(folder: &Path) -> Result<Vec<String>> {
    let packed = Command::new("bun")
        .args(["pm", "pack", "--dry-run", "--ignore-scripts"])
        .current_dir(folder)
        .env("NO_COLOR", "1")
        .env("FORCE_COLOR", "0")
        .output()
        .map_err(Error::file("cannot run bun in", folder))?;
    if !packed.status.success() {
        let reason = String::from_utf8_lossy(&packed.stderr);
        return Err(Error::Invalid(format!("bun pm pack failed: {reason}")));
    }
    Ok(String::from_utf8_lossy(&packed.stdout)
        .lines()
        .filter_map(packed_path)
        .map(str::to_owned)
        .collect())
}

/// Every runtime module written in TypeScript under `directory`, by its path from the package root.
fn runtime_sources(directory: &Path, prefix: &str, found: &mut Vec<String>) -> Result<()> {
    let entries = std::fs::read_dir(directory).map_err(Error::file("cannot list", directory))?;
    for entry in entries {
        let entry = entry.map_err(Error::file("cannot list", directory))?;
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        let path = format!("{prefix}/{name}");
        if entry.path().is_dir() {
            runtime_sources(&entry.path(), &path, found)?;
            continue;
        }
        let is_module = path
            .strip_suffix(".ts")
            .is_some_and(|stem| !NOT_MODULES.iter().any(|ending| stem.ends_with(ending)));
        if is_module {
            found.push(path);
        }
    }
    Ok(())
}

/// A tarball, and what it is checked against.
struct Tarball<'package> {
    manifest: &'package Manifest,
    packed: HashSet<&'package str>,
    files: &'package [String],
}

impl Tarball<'_> {
    fn lacks(&self, target: &str) -> bool {
        !self
            .packed
            .contains(target.strip_prefix("./").unwrap_or(target))
    }

    /// What it should hold and does not, `sources` being the runtime's TypeScript modules.
    fn missing(&self, sources: &[String]) -> impl Iterator<Item = String> {
        let required = REQUIRED
            .iter()
            .filter(|required| self.lacks(required))
            .map(|file| format!("missing from the tarball: {file}"));
        let compiled = sources.iter().filter_map(|source| {
            let compiled = format!("{}.cjs", source.strip_suffix(".ts")?);
            self.lacks(&compiled)
                .then(|| format!("missing from the tarball: the compiled {compiled}"))
        });
        required.chain(compiled).collect::<Vec<_>>().into_iter()
    }

    /// Test code and executables, and scripts that run at install.
    fn unwanted(&self) -> impl Iterator<Item = String> + '_ {
        let files = self
            .files
            .iter()
            .filter(|file| {
                TEST_ENDINGS.iter().any(|ending| file.ends_with(ending))
                    || file.starts_with(TEST_FOLDER)
                    || file.ends_with(EXECUTABLE_ENDING)
            })
            .map(|file| format!("must not ship: {file}"));
        let scripts = INSTALL_SCRIPTS
            .iter()
            .filter(|name| self.manifest.scripts.contains_key(**name))
            .map(|script| {
                format!("runs {script} at install: the binaries are fetched when first needed")
            });
        let optional = (!self.manifest.optional_dependencies.is_empty())
            .then(|| "has optionalDependencies: the binaries are fetched, not packaged".to_owned());
        let scripts = scripts.chain(optional);
        files.chain(scripts).chain(self.unregistered())
    }

    /// The dependencies a consumer would install from somewhere other than the registry.
    fn unregistered(&self) -> impl Iterator<Item = String> + '_ {
        self.manifest
            .dependencies
            .iter()
            .chain(&self.manifest.peer_dependencies)
            .filter(|(_, specifier)| {
                UNREGISTERED_SPECIFIERS
                    .iter()
                    .any(|start| specifier.starts_with(start))
            })
            .map(|(name, specifier)| {
                format!("dependency {name} is {specifier}: bundle it, a consumer cannot install it")
            })
    }

    /// The paths the manifest names that it lacks.
    fn dangling(&self) -> impl Iterator<Item = String> + '_ {
        let bins = self
            .manifest
            .bin
            .values()
            .filter(|target| self.lacks(target))
            .map(|target| format!("bin points at {target}, which the tarball lacks"));
        // Every subpath a consumer imports (`vscode-svelte/chrome`, `/vscode`, ...) must be there
        let exports = self
            .manifest
            .exports
            .values()
            .flat_map(|value| match value {
                Value::Object(conditions) => conditions.values().collect(),
                other => vec![other],
            })
            .filter_map(Value::as_str)
            .filter(|target| self.lacks(target))
            .map(|target| format!("an export points at {target}, which the tarball lacks"));
        bins.chain(exports)
    }
}

/// What is wrong with a tarball of `files`.
fn problems(manifest: &Manifest, files: &[String], sources: &[String]) -> Vec<String> {
    let tarball = Tarball {
        manifest,
        packed: files.iter().map(String::as_str).collect(),
        files,
    };
    tarball
        .missing(sources)
        .chain(tarball.unwanted())
        .chain(tarball.dangling())
        .collect()
}

/// The files of the tarball of `folder`, with the build output it ships written for the look. The
/// compiled runtime is removed after, whether or not the packing worked; the `.mjs` files stay, since a
/// checkout that other repositories link needs them to run the command line.
fn tarball_files(folder: &Path, folder_variable: &str) -> Result<Vec<String>> {
    let packed = compile_runtime(folder, folder_variable, Compile::Write)
        .and_then(|()| bin_modules::write_all(folder))
        .and_then(|()| packed_files(folder));
    let cleaned = compile_runtime(folder, folder_variable, Compile::Clean);
    let files = packed?;
    cleaned?;
    Ok(files)
}

pub(crate) fn command(
    folder: &Path,
    arguments: &[OsString],
    folder_variable: &str,
) -> Result<ExitCode> {
    if !arguments.is_empty() {
        return Err(Error::Usage);
    }
    let files = tarball_files(folder, folder_variable)?;
    let manifest: Manifest = serde_json::from_str(&read(&folder.join("package.json"))?)
        .map_err(|error| Error::Invalid(format!("package.json: {error}")))?;
    let mut sources = Vec::new();
    runtime_sources(&folder.join(RUNTIME), RUNTIME, &mut sources)?;
    let found = problems(&manifest, &files, &sources);
    if !found.is_empty() {
        eprintln!("{}", found.join("\n"));
        return Ok(ExitCode::FAILURE);
    }
    println!(
        "The tarball holds {} files, the runtime and the TypeScript plugin sidecar among them",
        files.len()
    );
    Ok(ExitCode::SUCCESS)
}

#[cfg(test)]
mod tests {
    use crate::pack::{packed_path, problems, Manifest, REQUIRED};

    #[test]
    fn reads_the_paths_bun_lists() {
        assert_eq!(packed_path("packed 1.2KB src/a.ts"), Some("src/a.ts"));
        assert_eq!(packed_path("Total files: 3"), None);
    }

    #[test]
    fn names_what_a_tarball_lacks_and_must_not_ship() {
        let manifest: Manifest = serde_json::from_str(
            r#"{"scripts":{"postinstall":"x"},"optionalDependencies":{"a":"1"},"dependencies":{"pade-ide-bridge":"github:avi12/pade#x","zod":"^4.0.0"},"bin":{"a":"./src/launch.mjs"},"exports":{".":"./src/gone.ts","./x":{"default":"./src/cli.ts"}}}"#,
        )
        .unwrap();
        let mut files: Vec<String> = REQUIRED.iter().map(|file| (*file).to_owned()).collect();
        files.push("src/a.test.ts".to_owned());
        let sources = ["src/runtime/b.ts".to_owned()];
        let found = problems(&manifest, &files, &sources).join("\n");
        for expected in [
            "the compiled src/runtime/b.cjs",
            "must not ship: src/a.test.ts",
            "runs postinstall at install",
            "has optionalDependencies",
            "dependency pade-ide-bridge is github:avi12/pade#x",
            "an export points at ./src/gone.ts",
        ] {
            assert!(found.contains(expected), "{expected}: {found}");
        }
        assert!(!found.contains("bin points at"));
        assert!(!found.contains("dependency zod"));
    }
}
