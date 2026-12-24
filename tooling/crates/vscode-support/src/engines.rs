//! Which Chromium, Node and V8 each VS Code runs an extension on: the table that
//! `scripts/engines/gen.ts` writes and `src/shared/engines/oldest-engines.ts` reads too.

use std::fmt::{self, Display, Formatter};

use serde::Deserialize;

const TABLE: &str = include_str!("../../../../src/shared/engines/engines.generated.json");

/// A version, whose patch is 0 when it is not written.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Deserialize)]
#[serde(try_from = "String")]
pub struct Version {
    /// The first part.
    pub major: u32,
    minor: u32,
    patch: u32,
}

impl Version {
    /// The first version that `range` names, such as `^1.90.0` or `>=1.90`: the lowest one it takes.
    /// `None` for a range that names none, such as `*`.
    #[must_use]
    pub fn lowest_of(range: &str) -> Option<Self> {
        range
            .split(|character: char| !character.is_ascii_digit() && character != '.')
            .find_map(|run| {
                let mut parts = run.split('.').map(str::parse);
                let major = parts.next()?.ok()?;
                let minor = parts.next()?.ok()?;
                let patch = parts.next().and_then(Result::ok).unwrap_or_default();
                Some(Self {
                    major,
                    minor,
                    patch,
                })
            })
    }
}

impl TryFrom<String> for Version {
    type Error = String;

    fn try_from(text: String) -> Result<Self, Self::Error> {
        Self::lowest_of(&text).ok_or_else(|| format!("{text} is not a version"))
    }
}

impl Display for Version {
    fn fmt(&self, formatter: &mut Formatter<'_>) -> fmt::Result {
        let Self {
            major,
            minor,
            patch,
        } = self;
        write!(formatter, "{major}.{minor}")?;
        let has_patch = *patch > 0;
        if has_patch {
            write!(formatter, ".{patch}")?;
        }
        Ok(())
    }
}

/// What a VS Code runs an extension on, from `vscode` until the next row.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Engine {
    /// The first VS Code with these engines.
    pub(crate) vscode: Version,
    /// The Chromium of its windows, whose V8 the desktop's extension host has too.
    pub(crate) chromium: u32,
    /// The Node of its extension host.
    pub node: Version,
    /// The V8 of the plain Node a remote window's extension host is, as a Chrome version.
    pub(crate) remote_v8: u32,
}

impl Engine {
    /// The V8 that an extension host may have, the older of the two.
    pub(crate) fn host_v8(&self) -> u32 {
        self.chromium.min(self.remote_v8)
    }
}

/// The engines of every VS Code, oldest first.
#[derive(Debug, Clone, Deserialize)]
#[serde(transparent)]
pub struct Engines(Vec<Engine>);

impl Engines {
    /// Reads the table that is compiled in.
    pub fn load() -> serde_json::Result<Self> {
        serde_json::from_str(TABLE)
    }

    /// The engines of one version. One older than the table gets its first row.
    #[must_use]
    pub fn behind(&self, version: Version) -> Option<&Engine> {
        let Self(rows) = self;
        rows.iter()
            .rfind(|row| row.vscode <= version)
            .or_else(|| rows.first())
    }

    /// The newest engines.
    pub(crate) fn newest(&self) -> Option<&Engine> {
        self.0.last()
    }

    /// The first VS Code whose engines are as asked.
    pub(crate) fn first_with(&self, is_enough: impl Fn(&Engine) -> bool) -> Option<Version> {
        let Self(rows) = self;
        rows.iter().find(|row| is_enough(row)).map(|row| row.vscode)
    }
}

#[cfg(test)]
mod tests {
    use crate::engines::{Engines, Version};

    fn version(text: &str) -> Version {
        Version::lowest_of(text).unwrap()
    }

    #[test]
    fn a_range_gives_the_lowest_version_it_takes() {
        assert_eq!(version("^1.105.0").to_string(), "1.105");
        assert_eq!(version(">=1.90 <2").to_string(), "1.90");
        assert_eq!(version("~1.99.3").to_string(), "1.99.3");
        assert!(version("1.99.3") < version("1.105.0"));
        assert_eq!(Version::lowest_of("*"), None);
        assert_eq!(Version::lowest_of("latest"), None);
    }

    #[test]
    fn a_version_has_the_engines_of_the_last_change_before_it() {
        let engines = Engines::load().unwrap();
        let chromium = |text| engines.behind(version(text)).unwrap().chromium;
        assert_eq!(chromium("1.105.1"), 138);
        assert_eq!(chromium("1.107.0"), 142);
        assert_eq!(chromium("1.0.0"), 132);
        assert_eq!(chromium("99.0.0"), engines.newest().unwrap().chromium);
        let host = engines.behind(version("1.105.0")).unwrap();
        assert_eq!(
            (host.node.to_string(), host.host_v8()),
            ("22.19".to_owned(), 124)
        );
    }
}
