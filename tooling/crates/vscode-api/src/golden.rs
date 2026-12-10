//! The generated tables against the real declaration files: exact member counts, no drift from the
//! committed files, and the committed schema of the decision table.

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};

use crate::build::{split_proposals, tables, Table};
use crate::model::{Decision, DecisionEntry, Kind};
use crate::{read, Mode, DECISIONS_FILE, PROPOSED_BUNDLE, STABLE_TYPES};

/// Set to rewrite the committed schema instead of comparing to it.
const UPDATE_VARIABLE: &str = "UPDATE_CONTRACT";

/// Each namespace's members, apart by whether only a proposal declares them.
const MEMBERS_PER_NAMESPACE: &[(&str, usize)] = &[
    ("ai:proposed", 4),
    ("authentication:proposed", 1),
    ("authentication:stable", 4),
    ("chat:proposed", 9),
    ("chat:stable", 1),
    ("commands:proposed", 1),
    ("commands:stable", 4),
    ("comments:stable", 1),
    ("debug:proposed", 2),
    ("debug:stable", 18),
    ("env:proposed", 7),
    ("env:stable", 20),
    ("extensions:proposed", 1),
    ("extensions:stable", 3),
    ("interactive:proposed", 1),
    ("l10n:stable", 3),
    ("languages:proposed", 5),
    ("languages:stable", 40),
    ("lm:proposed", 7),
    ("lm:stable", 7),
    ("notebooks:proposed", 2),
    ("notebooks:stable", 3),
    ("scm:stable", 2),
    ("speech:proposed", 1),
    ("tasks:proposed", 2),
    ("tasks:stable", 8),
    ("tests:proposed", 5),
    ("tests:stable", 1),
    ("vscode:proposed", 325),
    ("vscode:stable", 505),
    ("window:proposed", 14),
    ("window:stable", 57),
    ("workspace:proposed", 22),
    ("workspace:stable", 45),
];

/// The stable members of each kind.
const STABLE_MEMBERS_PER_KIND: &[(&str, usize)] = &[
    ("Class", 121),
    ("Enum", 63),
    ("Event", 55),
    ("Function", 121),
    ("Interface", 301),
    ("Type", 20),
    ("Value", 41),
];

/// The members of each decision; the flag is whether only a proposal declares them.
const MEMBERS_PER_DECISION: &[((&str, bool), usize)] = &[
    (("Chrome", false), 5),
    (("Vscode", false), 706),
    (("Vscode", true), 409),
    (("Web", false), 11),
];

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..")
}

fn real_tables(root: &Path) -> Vec<Table> {
    let decisions: HashMap<String, DecisionEntry> =
        serde_json::from_str(&read(root, DECISIONS_FILE).unwrap()).unwrap();
    let bundle = read(root, PROPOSED_BUNDLE).unwrap();
    tables(
        &read(root, STABLE_TYPES).unwrap(),
        &split_proposals(&bundle),
        &decisions,
    )
    .unwrap()
}

fn counted<K: Ord>(
    table_set: &[Table],
    key: impl Fn(&str, &crate::model::Member) -> K,
) -> BTreeMap<K, usize> {
    let mut counts = BTreeMap::new();
    for table in table_set {
        for member in &table.members {
            *counts.entry(key(&table.namespace, member)).or_default() += 1;
        }
    }
    counts
}

#[test]
fn generated_files_are_current() {
    crate::run(&root(), Mode::Check).unwrap();
}

#[test]
fn members_per_namespace_and_origin() {
    let counts = counted(&real_tables(&root()), |namespace, member| {
        format!(
            "{namespace}:{}",
            if member.proposal.is_some() {
                "proposed"
            } else {
                "stable"
            }
        )
    });
    let expected: BTreeMap<String, usize> = MEMBERS_PER_NAMESPACE
        .iter()
        .copied()
        .map(|(key, count)| (key.to_owned(), count))
        .collect();
    assert_eq!(counts, expected);
}

#[test]
fn stable_members_per_kind() {
    let tables = real_tables(&root());
    let mut counts = BTreeMap::new();
    for member in tables
        .iter()
        .flat_map(|table| &table.members)
        .filter(|member| member.proposal.is_none())
    {
        *counts
            .entry(format!("{:?}", member.kind))
            .or_insert(0_usize) += 1;
    }
    let expected: BTreeMap<String, usize> = STABLE_MEMBERS_PER_KIND
        .iter()
        .copied()
        .map(|(key, count)| (key.to_owned(), count))
        .collect();
    assert_eq!(counts, expected);
    assert!(tables
        .iter()
        .flat_map(|table| &table.members)
        .any(|member| member.kind == Kind::Event));
}

#[test]
fn members_per_decision() {
    let counts = counted(&real_tables(&root()), |_, member| {
        (format!("{:?}", member.decision), member.proposal.is_some())
    });
    let expected: BTreeMap<(String, bool), usize> = MEMBERS_PER_DECISION
        .iter()
        .copied()
        .map(|((word, is_proposed), count)| ((word.to_owned(), is_proposed), count))
        .collect();
    assert_eq!(counts, expected);
}

#[test]
fn a_decision_for_a_missing_member_fails() {
    let decisions = HashMap::from([(
        "window.gone".to_owned(),
        DecisionEntry {
            decision: Decision::Web,
            parity: "web-1".into(),
            is_handle: false,
        },
    )]);
    let stable =
        "declare module 'vscode' { export namespace window { export function here(): void; } }";
    let result = tables(stable, &[], &decisions);
    assert!(
        matches!(result, Err(crate::Error::UnknownDecisions(names)) if names == ["window.gone"])
    );
}

#[test]
fn schema_matches_the_committed_contract() {
    let schema = crate::typescript::schema_text().unwrap();
    let file = root().join("tooling/contract/api/api.schema.json");
    if std::env::var_os(UPDATE_VARIABLE).is_some() {
        fs::write(&file, &schema).unwrap();
    }
    // Compared as values: the repository's formatter may lay the committed file out its own way
    let committed: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(&file).unwrap()).unwrap();
    let derived: serde_json::Value = serde_json::from_str(&schema).unwrap();
    assert_eq!(derived, committed, "run the tests with {UPDATE_VARIABLE}=1");
}

#[test]
fn output_is_identical_on_one_thread_and_many() {
    let on = |threads: usize| {
        let pool = rayon::ThreadPoolBuilder::new()
            .num_threads(threads)
            .build()
            .unwrap();
        pool.install(|| crate::outputs(&root()).unwrap())
    };
    assert_eq!(on(1), on(8));
}
