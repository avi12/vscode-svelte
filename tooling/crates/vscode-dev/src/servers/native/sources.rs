//! The files a build of the servers reads.

use std::path::{Path, PathBuf};

use crate::watching::contents::files_under;

/// The folder cargo reads its configuration from.
pub(super) const CARGO_FOLDER: &str = ".cargo";
pub(super) const BUILD_OUTPUT: &str = "target";
/// What cargo and rustup read besides the manifests, in a workspace and each folder up to the
/// repository's root: the configuration and the toolchain pin.
const BUILD_SETTING_FILES: [&str; 4] = [
    ".cargo/config.toml",
    ".cargo/config",
    "rust-toolchain.toml",
    "rust-toolchain",
];
const WORKSPACE_FILES: [&str; 2] = ["Cargo.toml", "Cargo.lock"];
const SOURCE_EXTENSIONS: [&str; 3] = ["rs", "toml", "js"];
const CRATES: &str = "crates";
/// How far above a workspace its repository's root is looked for.
const MAX_REPOSITORY_DEPTH: usize = 4;
const REPOSITORY_MARKER: &str = ".git";

/// The workspace folder and each folder above it up to its repository's root; the workspace alone
/// when none is found.
pub(super) fn setting_folders(workspace: &Path) -> Vec<PathBuf> {
    let mut folders = Vec::new();
    for folder in workspace.ancestors().take(MAX_REPOSITORY_DEPTH + 1) {
        folders.push(folder.to_path_buf());
        if folder.join(REPOSITORY_MARKER).exists() {
            return folders;
        }
    }
    vec![workspace.to_path_buf()]
}

fn is_source(file: &Path) -> bool {
    file.extension()
        .is_some_and(|found| SOURCE_EXTENSIONS.iter().any(|name| found == *name))
}

/// The files a build of the servers in `workspaces` reads, whether they exist or not.
pub(super) fn server_sources(workspaces: &[PathBuf]) -> Vec<PathBuf> {
    let mut sources = Vec::new();
    for workspace in workspaces {
        sources.extend(WORKSPACE_FILES.map(|name| workspace.join(name)));
        for folder in setting_folders(workspace) {
            sources.extend(BUILD_SETTING_FILES.map(|name| folder.join(name)));
        }
        let crates = files_under(&workspace.join(CRATES)).into_iter();
        sources.extend(crates.filter(|file| is_source(file)));
    }
    sources
}

#[cfg(test)]
mod tests {
    use std::fs;

    use crate::servers::native::sources::{server_sources, setting_folders};

    #[test]
    fn names_the_manifests_and_the_crates_sources() -> std::io::Result<()> {
        let base = tempfile::tempdir()?;
        let workspace = base.path().join("workspace");
        let source = workspace.join("crates/one/src/main.rs");
        fs::create_dir_all(workspace.join("crates/one/src"))?;
        fs::create_dir(workspace.join(".git"))?;
        fs::write(&source, "fn main() {}")?;
        fs::write(workspace.join("crates/one/notes.md"), "")?;
        let mut expected = [
            "Cargo.toml",
            "Cargo.lock",
            ".cargo/config.toml",
            ".cargo/config",
            "rust-toolchain.toml",
            "rust-toolchain",
        ]
        .map(|name| workspace.join(name))
        .to_vec();
        expected.push(source);
        let found = server_sources(std::slice::from_ref(&workspace));
        assert_eq!(found, expected);
        Ok(())
    }

    #[test]
    fn names_the_settings_above_a_workspace_up_to_its_repository_root() -> std::io::Result<()> {
        let base = tempfile::tempdir()?;
        let repository = base.path().join("repository");
        let workspace = repository.join("tooling");
        fs::create_dir_all(repository.join(".git"))?;
        fs::create_dir_all(&workspace)?;
        assert_eq!(
            setting_folders(&workspace),
            [workspace.clone(), repository.clone()]
        );
        let found = server_sources(std::slice::from_ref(&workspace));
        assert!(found.contains(&repository.join(".cargo/config.toml")));
        assert!(found.contains(&repository.join("rust-toolchain.toml")));
        Ok(())
    }
}
