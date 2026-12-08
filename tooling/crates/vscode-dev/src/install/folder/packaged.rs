//! Which files `vsce` packages: all but those its own list and `.vscodeignore` name, as it reads
//! them.

use std::path::Path;

use vscode_sources::globs::{matcher, Matcher};

/// The file that names what the package leaves out.
pub(crate) const IGNORE_FILE: &str = ".vscodeignore";
/// What `vsce` leaves out of every package, of what is no hidden file and no code.
const ALWAYS_IGNORED: [&str; 14] = [
    "package-lock.json",
    "npm-debug.log",
    "yarn.lock",
    "yarn-error.log",
    "npm-shrinkwrap.json",
    "**/*.todo",
    "tslint.yaml",
    "appveyor.yml",
    "ISSUE_TEMPLATE.md",
    "CONTRIBUTING.md",
    "PULL_REQUEST_TEMPLATE.md",
    "CODE_OF_CONDUCT.md",
    "**/*.vsix",
    "**/*.vsixmanifest",
];

/// A pattern as `vsce` reads it: one whose last part has no `*` names a folder's files too.
fn expanded(pattern: &str) -> impl Iterator<Item = String> + '_ {
    let last = pattern.rsplit('/').next().unwrap_or(pattern);
    let below = (!last.contains('*')).then(|| format!("{}/**", pattern.trim_end_matches('/')));
    std::iter::once(pattern.to_owned()).chain(below)
}

pub(crate) struct Packaged {
    ignored: Matcher,
    kept: Matcher,
}

impl Packaged {
    pub(crate) fn read(root: &Path) -> Self {
        // Without the file, only what `vsce` always leaves out
        let written = std::fs::read_to_string(root.join(IGNORE_FILE)).unwrap_or_default();
        let lines = written
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty() && !line.starts_with('#'));
        let (negations, ignores): (Vec<&str>, Vec<&str>) = ALWAYS_IGNORED
            .into_iter()
            .chain(lines)
            .partition(|line| line.starts_with('!'));
        let negated = negations
            .iter()
            .filter_map(|line| line.strip_prefix('!'))
            .flat_map(expanded);
        Self {
            ignored: matcher(ignores.into_iter().flat_map(expanded)),
            kept: matcher(negated),
        }
    }

    /// Whether the package holds the file at `relative`, from the extension folder.
    pub(crate) fn holds(&self, relative: &Path) -> bool {
        !self.ignored.is_match(relative) || self.kept.is_match(relative)
    }
}
