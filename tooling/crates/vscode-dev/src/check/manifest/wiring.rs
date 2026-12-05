//! Whether the manifest names the bundles VS Code is to load, and no bundle that no entrypoint
//! makes: a renderer or a Markdown preview script runs only when the manifest contributes it.

use std::collections::BTreeSet;
use std::path::Path;

use serde::Deserialize;
use vscode_sources::{normalize, MANIFEST_FILE};

use crate::check::manifest::Problem;
use crate::support::entries::{Entry, EntryKind};
use crate::support::schema;

/// A renderer's `entrypoint`: its script, or the script that extends another renderer.
#[derive(Deserialize)]
#[serde(
    untagged,
    expecting = "`entrypoint` must be a path, or an object with a `path`"
)]
enum Script {
    Own(String),
    Extending { path: String },
}

impl Script {
    fn path(&self) -> &str {
        match self {
            Self::Own(path) | Self::Extending { path } => path,
        }
    }
}

#[derive(Deserialize)]
struct Renderer {
    entrypoint: Script,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Contributes {
    #[serde(rename = "notebookRenderer")]
    renderers: Vec<Renderer>,
    #[serde(rename = "markdown.previewScripts")]
    preview_scripts: Vec<String>,
    #[serde(rename = "markdown.previewStyles")]
    preview_styles: Vec<String>,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Manifest {
    contributes: Contributes,
}

/// The script, from the extension folder, that VS Code loads for an entry of `kind`.
fn contribution(kind: EntryKind) -> Option<&'static str> {
    match kind {
        EntryKind::Renderer => Some("contributes.notebookRenderer"),
        EntryKind::Preview => Some("contributes[\"markdown.previewScripts\"]"),
        // The build writes a plugin's contribution itself
        EntryKind::Server | EntryKind::Worker | EntryKind::TypeScriptPlugin => None,
    }
}

fn check(contributes: &Contributes, entries: &[Entry]) -> Vec<Problem> {
    let normalized = |path: &str| normalize(Path::new(path));
    let renderers = contributes
        .renderers
        .iter()
        .map(|one| normalized(one.entrypoint.path()));
    let scripts = contributes
        .preview_scripts
        .iter()
        .map(|path| normalized(path));
    let named: BTreeSet<_> = renderers.chain(scripts).collect();
    let unnamed = entries.iter().filter_map(|entry| {
        let place = contribution(entry.kind)?;
        (!named.contains(&normalized(&entry.output))).then(|| {
            Problem::warning(&format!(
                "{place} does not name ./{}, so VS Code never loads {}",
                entry.output,
                entry.file.file_name().unwrap_or_default().to_string_lossy()
            ))
        })
    });
    let made: BTreeSet<_> = entries
        .iter()
        .map(|entry| normalized(&entry.output))
        .collect();
    let styles = contributes
        .preview_styles
        .iter()
        .map(|path| normalized(path).with_extension("js"))
        .filter(|path| path.starts_with(EntryKind::Preview.folder()));
    // Only the folders the entries write are theirs to answer for
    let unmade = named
        .iter()
        .cloned()
        .chain(styles)
        .filter(|path| {
            [EntryKind::Renderer, EntryKind::Preview]
                .iter()
                .any(|kind| path.starts_with(kind.folder()))
                && !made.contains(path)
        })
        .map(|path| {
            Problem::error(format!(
                "{MANIFEST_FILE} names a bundle at {}, which no entrypoint makes",
                path.with_extension("").to_string_lossy().replace('\\', "/")
            ))
        });
    unnamed.chain(unmade).collect()
}

/// What is wrong between the manifest of `root` and `entries`; a manifest that cannot be read is
/// reported by the other checks.
pub(super) fn problems(root: &Path, entries: &[Entry]) -> Vec<Problem> {
    let manifest: Manifest = schema::read_file(&root.join(MANIFEST_FILE)).unwrap_or_default();
    check(&manifest.contributes, entries)
}

#[cfg(test)]
mod tests {
    use std::fs;

    use crate::check::manifest::wiring::problems;
    use crate::check::manifest::Severity;
    use crate::support::entries::discover;

    #[test]
    fn warns_of_an_unnamed_entry_and_refuses_a_bundle_nothing_makes() -> std::io::Result<()> {
        let root = tempfile::tempdir()?;
        for file in ["chart.renderer.ts", "math.preview.ts", "hash.worker.ts"] {
            fs::write(root.path().join(file), "")?;
        }
        let entries = discover(root.path());
        let manifest = r#"{"contributes": {
            "notebookRenderer": [{"entrypoint": {"extends": "x", "path": "./out/renderers/chart.js"}}],
            "markdown.previewScripts": ["./out/preview/gone.js", "./media/own.js"]
        }}"#;
        fs::write(root.path().join("package.json"), manifest)?;
        let found: Vec<(Severity, bool)> = problems(root.path(), &entries)
            .into_iter()
            .map(|one| (one.severity, one.message.contains("math")))
            .collect();
        assert_eq!(found, [(Severity::Warning, true), (Severity::Error, false)]);
        Ok(())
    }
}
