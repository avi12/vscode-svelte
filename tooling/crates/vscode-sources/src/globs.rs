//! Glob patterns over paths, where `*` stays within one part, as `minimatch` reads them.

use std::path::Path;

use globset::{GlobBuilder, GlobSet, GlobSetBuilder};

/// A set of patterns.
#[derive(Debug)]
pub struct Matcher(GlobSet);

impl Matcher {
    /// Whether some pattern names `path`.
    pub fn is_match(&self, path: &Path) -> bool {
        self.0.is_match(path)
    }
}

/// The matcher of `patterns`; one that is no glob names nothing.
pub fn matcher(patterns: impl IntoIterator<Item = String>) -> Matcher {
    let mut builder = GlobSetBuilder::new();
    for pattern in patterns {
        let glob = GlobBuilder::new(&pattern).literal_separator(true).build();
        match glob {
            Ok(glob) => {
                builder.add(glob);
            }
            Err(error) => eprintln!("{error}"),
        }
    }
    Matcher(builder.build().unwrap_or_else(|error| {
        eprintln!("{error}");
        GlobSet::empty()
    }))
}
