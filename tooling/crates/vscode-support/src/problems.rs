//! Everything that makes the table wrong: a feature nobody classified, a stale row, and a claim
//! without a test.

use std::collections::HashSet;
use std::path::Path;

use crate::data::{Answer, Origin};
use crate::model::Model;

/// Each finished proposal is one feature, by a link of the map.
fn proposals(model: &Model) -> Vec<String> {
    let finished: HashSet<&str> = model
        .map
        .snapshot
        .finished
        .iter()
        .map(|proposal| proposal.name.as_str())
        .collect();
    let mut linked = HashSet::new();
    let mut problems = Vec::new();
    for link in &model.map.links {
        let name = link.proposal.as_str();
        let id = link.origin.id();
        if !linked.insert(name) {
            problems.push(format!("the proposal \"{name}\" is linked twice"));
        }
        if !finished.contains(name) {
            problems.push(format!(
                "\"{name}\" is no finished proposal of the snapshot"
            ));
        }
        let is_known = model.web.contains_key(id);
        match link.origin {
            Origin::Feature(_) if !is_known => problems.push(format!(
                "the proposal \"{name}\" is linked to {id}, which web-features does not have"
            )),
            Origin::Own { .. } if is_known => problems.push(format!(
                "web-features has {id} now, so link the proposal \"{name}\" to that"
            )),
            Origin::Feature(_) | Origin::Own { .. } => {}
        }
    }
    let missing = model
        .map
        .snapshot
        .finished
        .iter()
        .filter(|proposal| !linked.contains(proposal.name.as_str()));
    problems.extend(missing.map(|proposal| {
        format!(
            "the finished proposal \"{}\" is linked to no feature in proposals.json",
            proposal.name
        )
    }));
    problems
}

/// A feature has a row exactly when the oldest VS Code lacks it.
fn rows(model: &Model) -> Vec<String> {
    let oldest = model.oldest;
    let mut problems = Vec::new();
    let mut seen = HashSet::new();
    for (id, _) in &model.map.rows {
        if !seen.insert(id.as_str()) {
            problems.push(format!("{id} has more than one row"));
        }
        if !model.features.iter().any(|feature| feature.id == *id) {
            problems.push(format!("{id} has a row but is no feature"));
        }
    }
    for feature in &model.features {
        let id = &feature.id;
        match (&feature.row, feature.is_native()) {
            (None, false) => problems.push(format!(
                "{id} ({}) is in no row of rows.json, and VS Code {oldest} lacks it: say what the framework does for it",
                feature.title
            )),
            (Some(_), true) => problems.push(format!(
                "{id} has a row, and every VS Code from {oldest} has it: remove the row"
            )),
            (Some(_), false) | (None, true) => {}
        }
    }
    problems
}

/// What the framework does is proven by a test that is there.
fn proofs(model: &Model, root: &Path) -> Vec<String> {
    let mut problems = Vec::new();
    for (id, row) in &model.map.rows {
        if row.why.is_empty() {
            problems.push(format!("{id} has a row that does not say why"));
        }
        let is_claim = matches!(row.answer, Answer::Compiled | Answer::Polyfilled);
        let is_unproven = is_claim && row.proof.is_empty();
        if is_unproven {
            problems.push(format!("{id} claims an answer that no test proves"));
        }
        let missing = row.proof.iter().filter(|file| !root.join(file).is_file());
        problems
            .extend(missing.map(|file| format!("{id} names the test {file}, which is not there")));
    }
    problems
}

/// Everything wrong with the map, in the order it is found.
pub(crate) fn all(model: &Model, root: &Path) -> Vec<String> {
    [proposals(model), rows(model), proofs(model, root)].concat()
}

#[cfg(test)]
mod tests {
    use crate::data::{Answer, Finished, Map, Row};
    use crate::problems::all;
    use crate::{load, repository};

    fn problems_with(change: impl FnOnce(&mut Map)) -> Vec<String> {
        let root = repository();
        let mut map = Map::load().unwrap();
        change(&mut map);
        all(&load(&root, map).unwrap(), &root)
    }

    fn row(answer: Answer, proof: &[&str]) -> Row {
        Row {
            answer,
            why: "because".to_owned(),
            proof: proof.iter().map(|file| (*file).to_owned()).collect(),
        }
    }

    #[test]
    fn the_real_map_is_whole() {
        assert_eq!(problems_with(|_| {}), Vec::<String>::new());
    }

    #[test]
    fn a_feature_nobody_classified_is_found() {
        let found = problems_with(|map| {
            map.rows
                .retain(|(id, _)| id != "corner-shape" && id != "getorinsert");
        });
        assert_eq!(
            found,
            [
                "getorinsert (Upsert) is in no row of rows.json, and VS Code 1.105 lacks it: say what the framework does for it",
                "corner-shape (corner-shape) is in no row of rows.json, and VS Code 1.105 lacks it: say what the framework does for it"
            ]
        );
    }

    #[test]
    fn a_row_that_is_stale_doubled_or_unproven_is_found() {
        let found = problems_with(|map| {
            let as_written = || row(Answer::AsWritten, &[]);
            map.rows.retain(|(id, _)| id != "temporal");
            map.rows.extend([
                ("nesting".to_owned(), as_written()),
                ("no-such-feature".to_owned(), as_written()),
                ("alpha".to_owned(), as_written()),
                (
                    "temporal".to_owned(),
                    row(Answer::Polyfilled, &["src/gone.test.ts"]),
                ),
            ]);
            if let Some((_, first)) = map.rows.first_mut() {
                *first = row(Answer::Compiled, &[]);
            }
        });
        assert_eq!(
            found,
            [
                "no-such-feature has a row but is no feature",
                "alpha has more than one row",
                "nesting has a row, and every VS Code from 1.105 has it: remove the row",
                "text-modules claims an answer that no test proves",
                "temporal names the test src/gone.test.ts, which is not there",
            ]
        );
    }

    #[test]
    fn a_proposal_without_a_link_and_a_link_without_a_proposal_are_found() {
        let found = problems_with(|map| {
            map.links.retain(|link| link.proposal != "BigInt");
            if let Some(proposal) = map.snapshot.finished.first_mut() {
                *proposal = Finished {
                    name: "Pipelines".to_owned(),
                    edition: proposal.edition,
                };
            }
        });
        assert!(
            found.contains(&"\"Import Text\" is no finished proposal of the snapshot".to_owned())
        );
        for name in ["Pipelines", "BigInt"] {
            assert!(found.contains(&format!(
                "the finished proposal \"{name}\" is linked to no feature in proposals.json"
            )));
        }
    }
}
