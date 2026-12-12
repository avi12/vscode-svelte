//! What `vscode-svelte test` runs, and with which arguments, in a downloaded VS Code, in
//! `@vscode/test-cli` or in a web extension host.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use vscode_sources::{normalize, MANIFEST_FILE, NODE_MODULES};

use crate::plan::{Error, Result};

/// The defaults of the command, which its usage text in TypeScript names too.
const DEFAULTS: &str = include_str!("../../../../../src/commands/integration-test/defaults.json");
/// The configurations of `@vscode/test-cli`, as it looks them up.
const CONFIG_FILES: [&str; 4] = [
    ".vscode-test.js",
    ".vscode-test.cjs",
    ".vscode-test.mjs",
    ".vscode-test.json",
];
const TYPESCRIPT_EXTENSIONS: [&str; 6] = ["ts", "cts", "mts", "tsx", "ctsx", "mtsx"];
const WORKSPACE_FILE_EXTENSION: &str = ".code-workspace";
/// The publisher of the extensions VS Code comes with, which no marketplace installs.
const BUILT_IN_PREFIX: &str = "vscode.";

/// A test runner an extension installs itself: its package, and the command it installs.
#[derive(Debug, Clone, Copy)]
struct Tool {
    package: &'static str,
    command: &'static str,
}

/// Runs what `.vscode-test.*` configures.
const CLI: Tool = Tool {
    package: "@vscode/test-cli",
    command: "vscode-test",
};
/// Runs tests in a web extension host.
const WEB: Tool = Tool {
    package: "@vscode/test-web",
    command: "vscode-test-web",
};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Defaults {
    tests_file: String,
    typescript_tests_file: String,
    compiled_folder: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Request {
    /// The extension folder.
    root: PathBuf,
    /// The tests' entry, relative to the extension folder or absolute.
    tests: Option<String>,
    version: Option<String>,
    workspace: Option<String>,
    /// More arguments for what runs the tests.
    args: Vec<String>,
    is_web: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    #[serde(default)]
    extension_dependencies: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct ToolManifest {
    bin: Bin,
}

/// How a package names its commands.
#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum Bin {
    One(String),
    Named(std::collections::HashMap<String, String>),
}

/// What to run.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(
    tag = "mode",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub(super) enum Plan {
    /// A downloaded VS Code with a profile of its own: the caller adds the profile's folders
    /// between `launch_before` and `launch_after`, and to `install_arguments`.
    Desktop {
        tests_file: PathBuf,
        /// Whether the tests are TypeScript, which is compiled to `compiled` first.
        is_typescript: bool,
        compiled: Compiled,
        install_arguments: Vec<String>,
        launch_before: Vec<String>,
        launch_after: Vec<String>,
        /// Whether to install the dependencies first.
        has_dependencies: bool,
    },
    /// `@vscode/test-cli`, which reads the configurations and installs the dependencies itself.
    Configured { script: PathBuf, args: Vec<String> },
    /// `@vscode/test-web`, after the tests are compiled to `compiled`.
    Web {
        tests_file: PathBuf,
        compiled: Compiled,
        script: PathBuf,
        args: Vec<String>,
    },
}

/// Where compiled tests go while they run: inside the extension folder, so they find its
/// dependencies.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) struct Compiled {
    folder: PathBuf,
    file: PathBuf,
}

fn defaults() -> Result<Defaults> {
    serde_json::from_str(DEFAULTS).map_err(Error::Request)
}

fn is_typescript(file: &Path) -> bool {
    file.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| TYPESCRIPT_EXTENSIONS.contains(&extension))
}

fn dependencies(root: &Path) -> Result<Vec<String>> {
    let file = root.join(MANIFEST_FILE);
    let text = std::fs::read_to_string(&file).map_err(|_| Error::NoManifest(root.to_path_buf()))?;
    let manifest: Manifest = serde_json::from_str(&text).map_err(|error| Error::Manifest {
        file,
        reason: error.to_string(),
    })?;
    Ok(manifest
        .extension_dependencies
        .into_iter()
        .filter(|id| !id.starts_with(BUILT_IN_PREFIX))
        .collect())
}

fn tests_file(request: &Request, defaults: &Defaults) -> Result<PathBuf> {
    let fallback = [&defaults.tests_file, &defaults.typescript_tests_file]
        .into_iter()
        .find(|file| request.root.join(file).exists())
        .unwrap_or(&defaults.tests_file);
    let file = normalize(
        &request
            .root
            .join(request.tests.as_ref().unwrap_or(fallback)),
    );
    if !file.exists() {
        return Err(Error::NoTests(file));
    }
    Ok(file)
}

fn workspace(request: &Request) -> Result<Option<PathBuf>> {
    let Some(workspace) = &request.workspace else {
        return Ok(None);
    };
    let resolved = normalize(&request.root.join(workspace));
    if !resolved.exists() {
        return Err(Error::NoWorkspace(resolved));
    }
    Ok(Some(resolved))
}

fn compiled(root: &Path, file: &Path, defaults: &Defaults) -> Compiled {
    let folder = normalize(&root.join(&defaults.compiled_folder));
    let name = file.file_stem().unwrap_or_default().to_string_lossy();
    Compiled {
        file: folder.join(format!("{name}.cjs")),
        folder,
    }
}

/// The script of the tool's command, looked up as Node does from the extension folder.
fn tool_script(root: &Path, tool: Tool) -> Result<PathBuf> {
    for folder in normalize(root).ancestors() {
        let installed = tool
            .package
            .split('/')
            .fold(folder.join(NODE_MODULES), |path, part| path.join(part));
        let manifest = installed.join(MANIFEST_FILE);
        let Ok(text) = std::fs::read_to_string(&manifest) else {
            continue;
        };
        let parsed: ToolManifest = serde_json::from_str(&text).map_err(|error| Error::Tool {
            file: manifest.clone(),
            reason: error.to_string(),
        })?;
        let script = match parsed.bin {
            Bin::One(script) => Some(script),
            Bin::Named(mut names) => names.remove(tool.command),
        };
        let script = script.ok_or_else(|| Error::Tool {
            file: manifest,
            reason: format!("it has no {} command", tool.command),
        })?;
        return Ok(installed.join(script));
    }
    Err(Error::ToolMissing(tool.package))
}

fn configured(request: &Request) -> Result<Plan> {
    if request.workspace.is_some() {
        return Err(Error::ConfiguredWorkspace);
    }
    let mut args = Vec::new();
    if let Some(version) = &request.version {
        args.extend(["--code-version".to_owned(), version.clone()]);
    }
    args.extend(request.args.iter().cloned());
    Ok(Plan::Configured {
        script: tool_script(&request.root, CLI)?,
        args,
    })
}

fn web(request: &Request, defaults: &Defaults) -> Result<Plan> {
    let file = tests_file(request, defaults)?;
    let workspace = workspace(request)?;
    let is_workspace_file = workspace
        .as_ref()
        .is_some_and(|path| path.to_string_lossy().ends_with(WORKSPACE_FILE_EXTENSION));
    if is_workspace_file {
        return Err(Error::WebWorkspaceFile);
    }
    let script = tool_script(&request.root, WEB)?;
    let compiled = compiled(&request.root, &file, defaults);
    let root = request.root.to_string_lossy();
    let mut args = vec![
        "--headless".to_owned(),
        format!("--extensionDevelopmentPath={root}"),
        format!("--extensionTestsPath={}", compiled.file.to_string_lossy()),
    ];
    if let Some(version) = &request.version {
        args.push(format!("--quality={version}"));
    }
    for id in dependencies(&request.root)? {
        args.push(format!("--extensionId={id}"));
    }
    args.extend(request.args.iter().cloned());
    // The folder is the one argument without a name
    args.extend(workspace.map(|path| path.to_string_lossy().into_owned()));
    Ok(Plan::Web {
        tests_file: file,
        compiled,
        script,
        args,
    })
}

fn desktop(request: &Request, defaults: &Defaults) -> Result<Plan> {
    let file = tests_file(request, defaults)?;
    let workspace = workspace(request)?;
    let dependencies = dependencies(&request.root)?;
    let has_dependencies = !dependencies.is_empty();
    let install_arguments = dependencies
        .into_iter()
        .flat_map(|id| ["--install-extension".to_owned(), id])
        .collect();
    // VS Code opens what comes first
    let launch_before = workspace
        .map(|path| path.to_string_lossy().into_owned())
        .into_iter()
        .collect();
    // It would disable the dependencies too; the temporary folder holds nothing else
    let mut launch_after = Vec::new();
    if !has_dependencies {
        launch_after.push("--disable-extensions".to_owned());
    }
    launch_after.extend(request.args.iter().cloned());
    Ok(Plan::Desktop {
        compiled: compiled(&request.root, &file, defaults),
        is_typescript: is_typescript(&file),
        tests_file: file,
        install_arguments,
        launch_before,
        launch_after,
        has_dependencies,
    })
}

/// A `.vscode-test.*` configuration runs unless `tests` names a file or the host is the web.
pub(super) fn plan(request: &Request) -> Result<Plan> {
    let defaults = defaults()?;
    if request.is_web {
        return web(request, &defaults);
    }
    let is_configured = request.tests.is_none()
        && CONFIG_FILES
            .iter()
            .any(|file| request.root.join(file).exists());
    if is_configured {
        configured(request)
    } else {
        desktop(request, &defaults)
    }
}

#[cfg(test)]
mod tests;
