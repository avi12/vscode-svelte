//! Joins the stable and proposed declarations with the decision table into the tables.

use std::collections::{BTreeMap, HashMap, HashSet};

use rayon::prelude::*;

use crate::error::{Error, Result};
use crate::model::{Decision, DecisionEntry, Declared, Member};
use crate::parse::declarations;

/// The namespace the top-level classes, enums, interfaces and types are tabled under.
pub(crate) const TOP_LEVEL: &str = "vscode";
/// Marks the start of each proposal in the bundle; the proposal's name follows.
pub(crate) const PROPOSAL_MARKER: &str = "//// proposal: ";

/// The folder under `src/shared/api/generated/` of each namespace's file.
const STABLE_LABEL: &str = "@types/vscode";

/// The folder of the generated tables a namespace's own goes in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Group {
    UserInterface,
    Workspace,
    Language,
    Types,
}

impl Group {
    pub(crate) const fn folder(self) -> &'static str {
        match self {
            Self::UserInterface => "ui",
            Self::Workspace => "workspace",
            Self::Language => "language",
            Self::Types => "types",
        }
    }
}

const NAMESPACE_GROUPS: [(&str, Group); 20] = [
    ("window", Group::UserInterface),
    ("env", Group::UserInterface),
    ("commands", Group::UserInterface),
    ("l10n", Group::UserInterface),
    ("extensions", Group::UserInterface),
    ("authentication", Group::UserInterface),
    ("interactive", Group::UserInterface),
    ("workspace", Group::Workspace),
    ("tasks", Group::Workspace),
    ("debug", Group::Workspace),
    ("scm", Group::Workspace),
    ("tests", Group::Workspace),
    ("comments", Group::Workspace),
    ("languages", Group::Language),
    ("notebooks", Group::Language),
    ("chat", Group::Language),
    ("lm", Group::Language),
    ("ai", Group::Language),
    ("speech", Group::Language),
    (TOP_LEVEL, Group::Types),
];

/// The members that share a file.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Table {
    /// The `vscode` namespace, or `vscode` for the top level.
    pub(crate) namespace: String,
    pub(crate) group: Group,
    /// The file's name before `.generated.ts`.
    pub(crate) stem: String,
    pub(crate) members: Vec<Member>,
}

/// One proposal of the bundle.
pub(crate) struct Proposal<'a> {
    pub(crate) name: &'a str,
    pub(crate) text: &'a str,
}

/// The proposals of the bundle, in file order.
pub(crate) fn split_proposals(bundle: &str) -> Vec<Proposal<'_>> {
    bundle
        .split(PROPOSAL_MARKER)
        .skip(1)
        .map(|section| {
            let (name, text) = section.split_once('\n').unwrap_or((section, ""));
            Proposal {
                name: name.trim(),
                text,
            }
        })
        .collect()
}

fn group_of(namespace: &str) -> Result<Group> {
    NAMESPACE_GROUPS
        .iter()
        .find_map(|(name, group)| (*name == namespace).then_some(*group))
        .ok_or_else(|| Error::NoGroup(namespace.to_owned()))
}

fn member_of(
    declared: &Declared,
    proposal: Option<&str>,
    decisions: &HashMap<String, DecisionEntry>,
) -> Member {
    let entry = decisions.get(&declared.path());
    Member {
        name: declared.name.clone(),
        kind: declared.kind,
        decision: entry.map_or(Decision::Vscode, |found| found.decision),
        parity: entry.map(|found| found.parity.clone()),
        is_handle: entry.is_some_and(|found| found.is_handle),
        proposal: proposal.map(str::to_owned),
    }
}

/// Every member once: the stable declaration wins over a proposed one, and the first proposal
/// over a later one. Tables come sorted by file name so the output is stable.
pub(crate) fn tables(
    stable: &str,
    proposals: &[Proposal<'_>],
    decisions: &HashMap<String, DecisionEntry>,
) -> Result<Vec<Table>> {
    let mut seen = HashSet::new();
    let mut by_stem: BTreeMap<String, Vec<Member>> = BTreeMap::new();
    let sources: Vec<(Option<&str>, &str, &str)> = std::iter::once((None, STABLE_LABEL, stable))
        .chain(
            proposals
                .iter()
                .map(|found| (Some(found.name), found.name, found.text)),
        )
        .collect();
    // Each file is parsed on its own thread with its own allocator; the results are merged in
    // source order, so the first declaration wins however the threads were scheduled
    let parsed: Vec<Vec<Declared>> = sources
        .par_iter()
        .map(|(_, label, text)| declarations(label, text))
        .collect::<Result<_>>()?;
    for ((proposal, _, _), found) in sources.iter().zip(parsed) {
        for declared in found {
            if !seen.insert(declared.path()) {
                continue;
            }
            let stem = match declared.kind.top_level_stem() {
                Some(top) if declared.namespace.is_empty() => top.to_owned(),
                _ => declared.namespace.clone(),
            };
            by_stem
                .entry(stem)
                .or_default()
                .push(member_of(&declared, *proposal, decisions));
        }
    }
    let mut unknown: Vec<String> = decisions
        .keys()
        .filter(|path| !seen.contains(*path))
        .cloned()
        .collect();
    if !unknown.is_empty() {
        unknown.sort();
        return Err(Error::UnknownDecisions(unknown));
    }
    by_stem
        .into_iter()
        .map(|(stem, members)| {
            let is_top = members
                .iter()
                .all(|member| member.kind.top_level_stem().is_some());
            let namespace = if is_top {
                TOP_LEVEL.to_owned()
            } else {
                stem.clone()
            };
            Ok(Table {
                group: group_of(&namespace)?,
                namespace,
                stem,
                members,
            })
        })
        .collect()
}
