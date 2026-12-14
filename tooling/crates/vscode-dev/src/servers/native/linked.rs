//! Which crates a program is built from: its own and each local one it links, as cargo resolves
//! them, so an edit of a library counts as an edit of the program's own sources, and an edit of
//! any other crate does not.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::process::Stdio;

use serde::Deserialize;
use vscode_sources::normalize;

use crate::servers::native::sources::CRATES;
use crate::support::framework;

/// This program's package.
pub(super) const OWN: &str = env!("CARGO_PKG_NAME");

/// The workspace's packages and what each depends on.
#[derive(Deserialize)]
pub(super) struct Metadata {
    packages: Vec<Package>,
    resolve: Resolve,
}

#[derive(Deserialize)]
struct Package {
    id: String,
    name: String,
    /// Where it was downloaded from; `None` for a local one.
    source: Option<String>,
    manifest_path: PathBuf,
}

#[derive(Deserialize)]
struct Resolve {
    nodes: Vec<Node>,
}

#[derive(Deserialize)]
struct Node {
    id: String,
    deps: Vec<Dependency>,
}

#[derive(Deserialize)]
struct Dependency {
    #[serde(rename = "pkg")]
    package_id: String,
    dep_kinds: Vec<DependencyKind>,
}

#[derive(Deserialize)]
struct DependencyKind {
    /// `None` for what the program links, unlike what only tests or build scripts use.
    kind: Option<String>,
}

/// What cargo knows of `workspace`; `None` when it cannot say. It asks without the network first,
/// which suffices once everything is downloaded; a fresh checkout lacks the packages only other
/// platforms use, and cargo then fetches them.
pub(super) fn metadata(workspace: &Path) -> Option<Metadata> {
    let ask = |extra: &[&str]| {
        let output = framework::background("cargo")
            .args(["metadata", "--format-version", "1"])
            .args(extra)
            .current_dir(workspace)
            .stderr(Stdio::null())
            .output()
            .ok()?;
        serde_json::from_slice(&output.stdout).ok()
    };
    ask(&["--offline"]).or_else(|| ask(&[]))
}

/// The folders of `package`'s crate and the local ones it links; `None` for an unknown package.
pub(super) fn folders(metadata: &Metadata, package: &str) -> Option<Vec<PathBuf>> {
    let local = |id: &str| {
        metadata
            .packages
            .iter()
            .find(|package| package.id == id && package.source.is_none())
    };
    let own = metadata
        .packages
        .iter()
        .find(|found| found.name == package && found.source.is_none())?;
    let mut seen = BTreeSet::new();
    let mut pending = vec![own.id.as_str()];
    let mut found = Vec::new();
    while let Some(id) = pending.pop() {
        let Some(package) = local(id).filter(|_| seen.insert(id)) else {
            continue;
        };
        found.extend(package.manifest_path.parent().map(normalize));
        let nodes = metadata.resolve.nodes.iter().filter(|node| node.id == id);
        let linked = nodes
            .flat_map(|node| &node.deps)
            .filter(|dependency| dependency.dep_kinds.iter().any(|one| one.kind.is_none()));
        pending.extend(linked.map(|dependency| dependency.package_id.as_str()));
    }
    Some(found)
}

/// Whether one of the `changed` sources of `workspaces` goes into a program: a file of a linked
/// crate, or of no crate, such as the lockfile. Any does while `linked` is unknown.
pub(super) fn is_linked(
    changed: &[PathBuf],
    workspaces: &[PathBuf],
    linked: Option<&[PathBuf]>,
) -> bool {
    let Some(linked) = linked else {
        return true;
    };
    changed.iter().map(|file| normalize(file)).any(|file| {
        let is_of_a_crate = workspaces
            .iter()
            .any(|workspace| file.starts_with(normalize(workspace).join(CRATES)));
        !is_of_a_crate || linked.iter().any(|folder| file.starts_with(folder))
    })
}

#[cfg(test)]
mod tests {
    use crate::servers::native::linked::{folders, is_linked, metadata, OWN};
    use crate::servers::native::WORKSPACES;
    use crate::support::framework::{self, TOOLING_FOLDER};

    #[test]
    fn an_edit_of_a_linked_library_is_one_of_this_program() {
        let workspaces = WORKSPACES.map(|workspace| framework::folder().join(workspace));
        let [own, shared] = &workspaces;
        let found = metadata(&framework::folder().join(TOOLING_FOLDER));
        let linked = found
            .and_then(|found| folders(&found, OWN))
            .unwrap_or_default();
        let is_own = |file| is_linked(&[file], &workspaces, Some(&linked));
        for file in [
            own.join("crates/vscode-dev/src/main.rs"),
            own.join("crates/vscode-sources/src/lib.rs"),
            own.join("crates/vscode-hot/src/lib.rs"),
            shared.join("crates/hot-core/src/lib.rs"),
            own.join("Cargo.lock"),
            shared.join("Cargo.toml"),
        ] {
            assert!(is_own(file.clone()), "{}", file.display());
        }
        for file in [
            own.join("crates/vscode-web/src/main.rs"),
            own.join("crates/vscode-relay/src/main.rs"),
            shared.join("crates/web-hot/src/lib.rs"),
        ] {
            assert!(!is_own(file.clone()), "{}", file.display());
        }
    }
}
