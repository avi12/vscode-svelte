//! Every feature with the first VS Code that has it and what the framework does for the older ones.

use std::collections::{HashMap, HashSet};

use indexmap::IndexMap;

use crate::data::{Answer, Finished, Language, Link, Map, Origin, Row, WebFeature};
use crate::engines::{Engine, Engines, Version};

/// How much of a feature the oldest VS Code has already.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Parts {
    pub(crate) had: usize,
    pub(crate) all: usize,
}

/// From when VS Code has a feature.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Since {
    /// Every VS Code the table is about has it.
    Always,
    From(Version),
    /// None has it yet.
    Never,
}

/// What an extension can count on, in the oldest VS Code too.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum State {
    Native,
    Compiled,
    Polyfilled,
    /// Only from this VS Code on.
    Newer(Version),
    /// A part of it, and all of it from this VS Code on, if any has it.
    InPart(Option<Version>),
    Unsupported,
}

/// One feature.
#[derive(Debug, Clone)]
pub(crate) struct Feature {
    pub(crate) id: String,
    pub(crate) title: String,
    pub(crate) language: Language,
    /// The year of the `ECMAScript` a finished proposal is in.
    pub(crate) edition: Option<u32>,
    pub(crate) parts: Parts,
    /// From when a window has it, and with it the desktop's extension host.
    pub(crate) window: Since,
    /// From when every extension host has it, one of a remote window included.
    pub(crate) host: Since,
    pub(crate) row: Option<Row>,
}

impl Feature {
    /// Whether every VS Code the table is about has it, wherever code of its language runs.
    pub(crate) fn is_native(&self) -> bool {
        self.everywhere() == Since::Always
    }

    /// From when it works everywhere. No stylesheet runs in an extension host.
    pub(crate) fn everywhere(&self) -> Since {
        match self.language {
            Language::JavaScript => self.window.max(self.host),
            Language::Css => self.window,
        }
    }

    /// What an extension can count on.
    pub(crate) fn state(&self) -> State {
        let answer = self
            .row
            .as_ref()
            .map_or(Answer::AsWritten, |row| row.answer);
        match (self.everywhere(), answer) {
            (Since::Always, _) => State::Native,
            (_, Answer::Compiled) => State::Compiled,
            (_, Answer::Polyfilled) => State::Polyfilled,
            (Since::From(version), Answer::AsWritten) => State::Newer(version),
            (Since::From(version), Answer::InPart) => State::InPart(Some(version)),
            (Since::Never, Answer::InPart) => State::InPart(None),
            (Since::Never, Answer::AsWritten) => State::Unsupported,
        }
    }
}

/// Everything the table says.
#[derive(Debug)]
pub(crate) struct Model {
    pub(crate) map: Map,
    pub(crate) web: IndexMap<String, WebFeature>,
    pub(crate) web_version: String,
    /// The oldest VS Code the table is about, and its engines.
    pub(crate) oldest: Version,
    pub(crate) oldest_engine: Engine,
    pub(crate) newest_engine: Engine,
    /// The finished proposals in their list's order, then the rest of the web's features.
    pub(crate) features: Vec<Feature>,
    /// What the standard dropped before any engine had it.
    pub(crate) dropped: Vec<String>,
}

/// What [`Model::build`] is made of.
pub(crate) struct Sources {
    pub(crate) map: Map,
    pub(crate) web: IndexMap<String, WebFeature>,
    pub(crate) web_version: String,
    pub(crate) engines: Engines,
    pub(crate) oldest: Version,
}

/// Answers from when a VS Code has what a Chrome has.
struct Timeline<'a> {
    engines: &'a Engines,
    oldest: Version,
    oldest_engine: &'a Engine,
}

impl Timeline<'_> {
    fn since(&self, chrome: Option<u32>, engine_of: impl Fn(&Engine) -> u32) -> Since {
        let Some(chrome) = chrome else {
            return Since::Never;
        };
        match self.engines.first_with(|row| engine_of(row) >= chrome) {
            Some(version) if version <= self.oldest => Since::Always,
            Some(version) => Since::From(version),
            None => Since::Never,
        }
    }

    /// What the oldest VS Code has, by the engine that code of a language runs on.
    fn parts(&self, language: Language, parts: &[Option<u32>]) -> Parts {
        let engine = match language {
            Language::JavaScript => self.oldest_engine.host_v8(),
            Language::Css => self.oldest_engine.chromium,
        };
        Parts {
            had: parts
                .iter()
                .flatten()
                .filter(|chrome| **chrome <= engine)
                .count(),
            all: parts.len(),
        }
    }

    fn feature(&self, id: &str, found: &WebFeature, row: Option<&Row>) -> Feature {
        Feature {
            id: id.to_owned(),
            title: found.name.clone(),
            language: found.language,
            edition: None,
            parts: self.parts(found.language, &found.parts),
            window: self.since(found.chrome, |engine| engine.chromium),
            host: self.since(found.chrome, Engine::host_v8),
            row: row.cloned(),
        }
    }
}

/// The feature of the web that a proposal is, or one made of what the map says.
fn origin_of(link: &Link, web: &IndexMap<String, WebFeature>) -> Option<WebFeature> {
    match &link.origin {
        Origin::Feature(id) => web.get(id).cloned(),
        Origin::Own { chrome, .. } => Some(WebFeature {
            name: link.proposal.clone(),
            language: Language::JavaScript,
            chrome: *chrome,
            parts: vec![*chrome],
            is_discouraged: false,
        }),
    }
}

impl Model {
    /// Puts the sources together. `None` when the table of engines is empty.
    pub(crate) fn build(sources: Sources) -> Option<Self> {
        let Sources {
            map,
            web,
            web_version,
            engines,
            oldest,
        } = sources;
        let oldest_engine = engines.behind(oldest)?.clone();
        let newest_engine = engines.newest()?.clone();
        let timeline = Timeline {
            engines: &engines,
            oldest,
            oldest_engine: &oldest_engine,
        };
        let rows: HashMap<&str, &Row> = map
            .rows
            .iter()
            .map(|(id, row)| (id.as_str(), row))
            .collect();
        let links: HashMap<&str, &Link> = map
            .links
            .iter()
            .map(|link| (link.proposal.as_str(), link))
            .collect();
        let mut taken = HashSet::new();
        let mut features = Vec::new();
        for Finished { name, edition } in &map.snapshot.finished {
            let Some(link) = links.get(name.as_str()) else {
                continue;
            };
            let id = link.origin.id();
            let Some(found) = origin_of(link, &web) else {
                continue;
            };
            taken.insert(id);
            features.push(Feature {
                title: name.clone(),
                edition: Some(*edition),
                ..timeline.feature(id, &found, rows.get(id).copied())
            });
        }
        let is_dropped = |found: &WebFeature| found.is_discouraged && found.chrome.is_none();
        let rest = web
            .iter()
            .filter(|(id, found)| !taken.contains(id.as_str()) && !is_dropped(found));
        features.extend(
            rest.map(|(id, found)| timeline.feature(id, found, rows.get(id.as_str()).copied())),
        );
        let dropped = web
            .values()
            .filter(|found| is_dropped(found))
            .map(|found| found.name.clone())
            .collect();
        Some(Self {
            map,
            web,
            web_version,
            oldest,
            oldest_engine,
            newest_engine,
            features,
            dropped,
        })
    }

    /// The features of a language.
    pub(crate) fn written_in(&self, language: Language) -> impl Iterator<Item = &Feature> {
        self.features
            .iter()
            .filter(move |feature| feature.language == language)
    }
}

#[cfg(test)]
mod tests {
    use crate::data::{web_features, Map};
    use crate::engines::{Engines, Version};
    use crate::model::{Model, Parts, Since, Sources, State};
    use crate::render::page;

    const WEB: &str = r#"{ "features": {
        "getorinsert": { "kind": "feature", "name": "getOrInsert()", "compat_features": ["javascript.a"],
            "status": { "support": { "chrome": "145" }, "by_compat_key": { "javascript.a": { "support": { "chrome": "145" } } } } },
        "intl-duration-format": { "kind": "feature", "name": "Intl.DurationFormat", "compat_features": ["javascript.b"],
            "status": { "support": { "chrome": "129" }, "by_compat_key": { "javascript.b": { "support": { "chrome": "129" } } } } },
        "overscroll-behavior": { "kind": "feature", "name": "overscroll-behavior", "compat_features": ["css.a", "css.b"],
            "status": { "support": { "chrome": "144" }, "by_compat_key": {
                "css.a": { "support": { "chrome": "138" } }, "css.b": { "support": { "chrome": "144" } } } } },
        "alpha": { "kind": "feature", "name": "alpha(<color>)", "compat_features": ["css.c"],
            "status": { "support": { "chrome": "999" }, "by_compat_key": { "css.c": { "support": { "chrome": "999" } } } } },
        "old": { "kind": "feature", "name": "Old", "compat_features": ["css.d"],
            "status": { "support": { "chrome": "1" }, "by_compat_key": { "css.d": { "support": { "chrome": "1" } } } } },
        "ime-mode": { "kind": "feature", "name": "ime-mode", "compat_features": ["css.e"], "discouraged": {},
            "status": { "support": {}, "by_compat_key": {} } }
    } }"#;

    fn model() -> Model {
        Model::build(Sources {
            map: Map::load().unwrap(),
            web: web_features(WEB).unwrap(),
            web_version: "1.0.0".to_owned(),
            engines: Engines::load().unwrap(),
            oldest: Version::lowest_of("^1.105.0").unwrap(),
        })
        .unwrap()
    }

    #[test]
    fn each_feature_has_the_first_versions_of_its_engines() {
        let model = model();
        let facts = |id: &str| {
            let found = model
                .features
                .iter()
                .find(|feature| feature.id == id)
                .unwrap();
            (found.window, found.host, found.state())
        };
        let version = |text| Version::lowest_of(text).unwrap();
        assert_eq!(
            facts("getorinsert"),
            (
                Since::From(version("1.123.0")),
                Since::Never,
                State::Polyfilled
            )
        );
        assert_eq!(
            facts("intl-duration-format"),
            (
                Since::Always,
                Since::From(version("1.123.0")),
                State::Newer(version("1.123.0"))
            )
        );
        let (window, _, state) = facts("overscroll-behavior");
        assert_eq!(
            (window, state),
            (
                Since::From(version("1.123.0")),
                State::InPart(Some(version("1.123.0")))
            )
        );
        assert_eq!(facts("alpha").2, State::Unsupported);
        assert_eq!(facts("old").2, State::Native);
        assert_eq!(model.dropped, ["ime-mode"]);
        let partial = model
            .features
            .iter()
            .find(|feature| feature.id == "overscroll-behavior");
        assert_eq!(partial.unwrap().parts, Parts { had: 1, all: 2 });
    }

    #[test]
    fn the_page_has_a_row_for_what_is_missing_and_a_name_for_the_rest() {
        let page = page(&model());
        let lines = [
            "| Upsert | 1.123 | none yet | polyfilled |",
            "| Intl.DurationFormat | every | 1.123 | needs 1.123 |",
            "| overscroll-behavior | in part, all of it needs 1.123 | 1 of 2 |",
            "| alpha(\\<color>) | not supported | 0 of 1 |",
            "1 features: Old",
        ];
        for line in lines {
            assert!(page.contains(line), "{line}");
        }
    }
}
