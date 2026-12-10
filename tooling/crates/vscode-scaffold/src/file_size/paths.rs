//! Which files the size limit applies to.

/// The kinds of source files.
#[derive(Debug, Clone, Copy)]
pub(super) enum Language {
    TypeScript,
    Svelte,
    Rust,
    Css,
    CommonJs,
    Module,
}

impl Language {
    const ALL: [Self; 6] = [
        Self::TypeScript,
        Self::Svelte,
        Self::Rust,
        Self::Css,
        Self::CommonJs,
        Self::Module,
    ];

    const fn extension(self) -> &'static str {
        match self {
            Self::TypeScript => ".ts",
            Self::Svelte => ".svelte",
            Self::Rust => ".rs",
            Self::Css => ".css",
            Self::CommonJs => ".cjs",
            Self::Module => ".mjs",
        }
    }

    pub(super) fn for_path(path: &str) -> Option<Self> {
        Self::ALL
            .into_iter()
            .find(|language| path.ends_with(language.extension()))
    }
}

const SOURCE_ROOTS: [&str; 3] = ["src/", "scripts/", "tooling/crates/"];
/// Test support, generated files and VS Code's vendored proposed API snapshot.
const EXCLUDED_PARTS: [&str; 4] = [
    "/tests/",
    "src/testing/",
    ".generated.",
    "scripts/api/proposed/",
];
/// Files that are tests, by how their paths end.
const TEST_ENDINGS: [&str; 2] = [".test.ts", "/tests.rs"];

/// Whether a repository path is non-test source the size limit applies to.
pub(super) fn is_measured(path: &str) -> bool {
    SOURCE_ROOTS.iter().any(|root| path.starts_with(root))
        && Language::for_path(path).is_some()
        && !TEST_ENDINGS.iter().any(|ending| path.ends_with(ending))
        && !EXCLUDED_PARTS.iter().any(|part| path.contains(part))
}

#[cfg(test)]
mod tests {
    use crate::file_size::paths::is_measured;

    #[test]
    fn measures_source_files_of_every_root() {
        for path in [
            "src/a.ts",
            "src/runtime/a.cjs",
            "scripts/a.ts",
            "tooling/crates/a/src/a.rs",
        ] {
            assert!(is_measured(path), "{path}");
        }
    }

    #[test]
    fn skips_tests_generated_and_vendored_files_and_everything_else() {
        for path in [
            "src/a.test.ts",
            "src/testing/a.ts",
            "tooling/crates/a/src/a/tests.rs",
            "tooling/crates/a/tests/a.rs",
            "src/shared/api/types.generated.ts",
            "scripts/api/proposed/vscode.d.ts",
            "docs/a.ts",
            "src/a.json",
        ] {
            assert!(!is_measured(path), "{path}");
        }
    }
}
