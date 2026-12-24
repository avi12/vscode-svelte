//! Whether the types of Node describe the Node that the extension runs on. With newer ones the
//! type check passes for an API that throws in the oldest VS Code the extension supports.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Deserialize;
use vscode_support::engines::{Engines, Version};

use crate::check::manifest::types::Manifest;
use crate::check::manifest::Problem;
use crate::support::schema;

/// From the folder of an extension, or from one above it in a workspace.
const TYPES_MANIFEST: &str = "node_modules/@types/node/package.json";

#[derive(Deserialize)]
struct Installed {
    version: Version,
}

/// The version of Node's types that the extension in `root` has.
fn installed(root: &Path) -> Option<Version> {
    let root = std::path::absolute(root).ok()?;
    let mut places = root.ancestors().map(|folder| folder.join(TYPES_MANIFEST));
    let file: PathBuf = places.find(|file| file.is_file())?;
    let found: Installed = schema::from_json(&fs::read(file).ok()?).ok()?;
    Some(found.version)
}

/// The problem, if the manifest asks for Node's types and those that are there are newer.
pub(super) fn problem(root: &Path, manifest: &Manifest) -> Option<Problem> {
    if !manifest.wants_node_types() {
        return None;
    }
    let oldest = Version::lowest_of(manifest.engines.vscode.as_deref()?)?;
    let table = Engines::load().ok()?;
    let node = table.behind(oldest)?.node;
    let types = installed(root)?;
    let is_newer = types.major > node.major;
    is_newer.then(|| {
        Problem::warning(&format!(
            "@types/node {} describes APIs that VS Code {oldest} lacks, which engines.vscode allows and which runs Node {node}: install @types/node@{}",
            types.major, node.major
        ))
    })
}

#[cfg(test)]
mod tests {
    use std::fs;

    use serde_json::{json, Value};

    use crate::check::manifest::problems;

    fn warnings(
        manifest: &Value,
        installed: Option<&str>,
    ) -> Result<Vec<String>, Box<dyn std::error::Error>> {
        let workspace = tempfile::tempdir()?;
        let root = workspace.path().join("extension");
        fs::create_dir(&root)?;
        fs::write(root.join("package.json"), manifest.to_string())?;
        if let Some(version) = installed {
            let types = workspace.path().join("node_modules/@types/node");
            fs::create_dir_all(&types)?;
            let text = json!({ "version": version }).to_string();
            fs::write(types.join("package.json"), text)?;
        }
        let found = problems(&root)?;
        Ok(found.into_iter().map(|problem| problem.message).collect())
    }

    #[test]
    fn warns_of_types_newer_than_the_oldest_node() -> Result<(), Box<dyn std::error::Error>> {
        let asking = |range: &str| {
            json!({
                "engines": { "vscode": range },
                "devDependencies": { "@types/node": "catalog:" }
            })
        };
        assert_eq!(
            warnings(&asking("^1.105.0"), Some("24.19.4"))?,
            ["@types/node 24 describes APIs that VS Code 1.105 lacks, which engines.vscode allows and which runs Node 22.19: install @types/node@22"]
        );
        let none = Vec::<String>::new();
        assert_eq!(warnings(&asking("^1.105.0"), Some("22.20.8"))?, none);
        assert_eq!(warnings(&asking("^1.123.0"), Some("24.19.4"))?, none);
        assert_eq!(warnings(&asking("*"), Some("24.19.4"))?, none);
        assert_eq!(warnings(&asking("^1.105.0"), None)?, none);
        let unasked = json!({ "engines": { "vscode": "^1.105.0" } });
        assert_eq!(warnings(&unasked, Some("24.19.4"))?, none);
        Ok(())
    }
}
