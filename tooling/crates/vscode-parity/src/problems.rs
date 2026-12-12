//! Everything that makes the mapping wrong: gaps, stale names, false claims and a broken
//! precedence.

use std::collections::HashSet;

use crate::data::{words, Row, Tier, OUTSIDE_LIBRARY, SUPERSEDED_BY_STANDARD};
use crate::model::{claims_of, implementations_of, is_chrome_entry, Model};

fn coverage(model: &Model) -> Vec<String> {
    let mut mapped = HashSet::new();
    let mut problems = Vec::new();
    for entry in &model.mapping.rows {
        let id = &entry.id;
        if !mapped.insert(id.as_str()) {
            problems.push(format!("{id} has more than one row"));
        }
        if !model.members.contains(id) {
            problems.push(format!("{id} has a row but is not in the installed types"));
        }
    }
    problems.extend(
        model
            .members
            .iter()
            .filter(|id| !mapped.contains(id.as_str()))
            .map(|id| format!("{id} has no row")),
    );
    problems
}

fn chrome_reference_exists(model: &Model, reference: &str) -> bool {
    model.chrome_namespaces.iter().any(|entry| {
        reference
            .strip_prefix(entry.namespace.as_str())
            .and_then(|rest| rest.strip_prefix('.'))
            .is_some_and(|member| entry.members.iter().any(|known| known == member))
    })
}

fn as_is_tier(id: &str, row: &Row) -> Vec<String> {
    let mut problems = Vec::new();
    if let Some(api) = row.api.as_deref().filter(|api| !api.is_empty()) {
        problems.push(format!("{id} is as is, yet names {api}"));
    }
    if !implementations_of(row).is_empty() {
        problems.push(format!("{id} is as is, yet src/web implements it"));
    }
    problems
}

fn web_tier(model: &Model, id: &str, row: &Row) -> Vec<String> {
    let api = row.api.as_deref().unwrap_or_default();
    let implementations = implementations_of(row);
    let is_known = OUTSIDE_LIBRARY.contains(&api) || model.globals.is_in_library(api);
    let is_chrome_only =
        !implementations.is_empty() && implementations.iter().all(|claim| is_chrome_entry(claim));
    let mut problems = Vec::new();
    if !is_known {
        problems.push(format!(
            "{id} names {api}, which is not a web standard name"
        ));
    }
    let is_unexplained = is_chrome_only && row.why.is_none();
    if is_unexplained {
        problems.push(format!(
            "{id} is a web row implemented only in chrome.*, without why"
        ));
    }
    problems
}

fn chrome_tier(model: &Model, id: &str, row: &Row) -> Vec<String> {
    let api = row.api.as_deref().unwrap_or_default();
    let superseded = SUPERSEDED_BY_STANDARD.iter().find(|(chrome, _)| {
        api.strip_prefix(chrome)
            .is_some_and(|rest| rest.starts_with('.'))
    });
    let is_standard_implemented = implementations_of(row)
        .iter()
        .any(|claim| !is_chrome_entry(claim));
    let mut problems = Vec::new();
    if !chrome_reference_exists(model, api) {
        problems.push(format!(
            "{id} names chrome.{api}, which @types/chrome does not declare"
        ));
    }
    if row.why.as_deref().is_none_or(str::is_empty) {
        problems.push(format!(
            "{id} chooses chrome.* without saying why no web standard fits"
        ));
    }
    if let Some((chrome, standard)) = superseded {
        problems.push(format!(
            "{id} chooses chrome.{chrome}, which {standard} covers"
        ));
    }
    if is_standard_implemented {
        problems.push(format!(
            "{id} chooses chrome.*, yet src/web implements it under a standard name"
        ));
    }
    problems
}

/// The order is web standard, `chrome.*`, as is: what a row names and claims has to agree with its
/// tier.
fn tiers(model: &Model) -> Vec<String> {
    model
        .mapping
        .rows
        .iter()
        .flat_map(|entry| match entry.row.tier {
            Tier::AsIs => as_is_tier(&entry.id, &entry.row),
            Tier::Web => web_tier(model, &entry.id, &entry.row),
            Tier::Chrome => chrome_tier(model, &entry.id, &entry.row),
        })
        .collect()
}

fn claimed(model: &Model) -> Vec<String> {
    let rows = model
        .mapping
        .rows
        .iter()
        .map(|entry| (entry.id.as_str(), entry.row.has.as_deref()));
    let areas = model
        .mapping
        .areas
        .iter()
        .map(|area| (area.title.as_str(), area.has.as_deref()));
    rows.chain(areas)
        .flat_map(|(owner, has)| {
            claims_of(has)
                .filter(|claim| !model.is_exported(claim))
                .map(move |claim| format!("{owner} claims {claim}, which is not exported"))
        })
        .collect()
}

fn web(model: &Model) -> Vec<String> {
    let mapping = &model.mapping;
    let ids: HashSet<&str> = mapping.rows.iter().map(|entry| entry.id.as_str()).collect();
    let mut problems: Vec<String> = model
        .classified
        .iter()
        .filter(|global| global.exclusion.is_none() && global.areas.len() != 1)
        .map(|global| {
            format!(
                "web global {} is in {} areas and no exclusion",
                global.name,
                global.areas.len()
            )
        })
        .collect();
    for (i_rule, rule) in mapping.exclusions.iter().enumerate() {
        if !model
            .classified
            .iter()
            .any(|global| global.exclusion == Some(i_rule))
        {
            problems.push(format!("exclusion \"{}\" matches nothing", rule.reason));
        }
    }
    for (i_area, area) in mapping.areas.iter().enumerate() {
        if !model
            .classified
            .iter()
            .any(|global| global.areas.contains(&i_area))
        {
            problems.push(format!("area \"{}\" matches nothing", area.title));
        }
    }
    let areas = mapping
        .areas
        .iter()
        .map(|area| (area.title.clone(), area.members.as_deref()));
    let chrome = mapping
        .chrome_areas
        .iter()
        .map(|(namespace, area)| (format!("chrome.{namespace}"), area.members.as_deref()));
    for (owner, members) in areas.chain(chrome) {
        problems.extend(
            words(members)
                .filter(|id| !ids.contains(id))
                .map(|id| format!("{owner} refers to {id}, which has no row")),
        );
    }
    problems
}

fn chrome(model: &Model) -> Vec<String> {
    let declared: HashSet<&str> = model
        .chrome_namespaces
        .iter()
        .map(|entry| entry.namespace.as_str())
        .collect();
    let mut problems: Vec<String> = model
        .chrome_namespaces
        .iter()
        .filter(|entry| entry.area.is_none())
        .map(|entry| format!("chrome.{} has no row", entry.namespace))
        .collect();
    problems.extend(
        model
            .mapping
            .chrome_areas
            .keys()
            .filter(|namespace| !declared.contains(namespace.as_str()))
            .map(|namespace| format!("chrome.{namespace} has a row but is not in the snapshot")),
    );
    problems
}

/// Everything wrong with the mapping, in the order it is found.
pub(crate) fn all(model: &Model) -> Vec<String> {
    [
        coverage(model),
        tiers(model),
        claimed(model),
        web(model),
        chrome(model),
    ]
    .concat()
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use crate::data::{MappedRow, Mapping, Row, Tier};
    use crate::model::{claims, Model};
    use crate::problems::all;
    use crate::{enumerate, repository};

    fn model_with(change: impl FnOnce(&mut Mapping)) -> Model {
        let mut mapping = Mapping::load().unwrap();
        change(&mut mapping);
        let exported: HashSet<String> = claims(&mapping).into_iter().collect();
        Model::build(mapping, enumerate(&repository()).unwrap(), exported).unwrap()
    }

    fn row(name: &str, tier: Tier, api: Option<&str>) -> MappedRow {
        MappedRow {
            id: format!("window.{name}"),
            namespace: "window".to_owned(),
            name: name.to_owned(),
            row: Row {
                tier,
                api: api.map(str::to_owned),
                why: None,
                has: None,
                is_native: false,
            },
        }
    }

    #[test]
    fn the_real_mapping_is_whole() {
        assert_eq!(all(&model_with(|_| {})), Vec::<String>::new());
    }

    #[test]
    fn a_duplicated_row_a_stale_row_and_a_missing_row_are_found() {
        let found = all(&model_with(|mapping| {
            let first = mapping.rows.first().cloned().unwrap();
            mapping.rows.push(first.clone());
            mapping.rows.push(row("noSuchThing", Tier::AsIs, None));
            mapping
                .rows
                .retain(|mapped| mapped.id != "window.showQuickPick");
        }));
        assert!(found.contains(&format!("{} has more than one row", first_id())));
        assert!(found.contains(
            &"window.noSuchThing has a row but is not in the installed types".to_owned()
        ));
        assert!(found.contains(&"window.showQuickPick has no row".to_owned()));
    }

    fn first_id() -> String {
        Mapping::load()
            .unwrap()
            .rows
            .first()
            .map(|mapped| mapped.id.clone())
            .unwrap()
    }

    #[test]
    fn a_row_has_to_agree_with_its_tier() {
        let found = all(&model_with(|mapping| {
            mapping
                .rows
                .push(row("a", Tier::AsIs, Some("Notification")));
            mapping.rows.push(row("b", Tier::Web, Some("NotAStandard")));
            mapping
                .rows
                .push(row("c", Tier::Chrome, Some("notifications.create")));
        }));
        assert!(found.contains(&"window.a is as is, yet names Notification".to_owned()));
        assert!(found
            .contains(&"window.b names NotAStandard, which is not a web standard name".to_owned()));
        assert!(found.contains(
            &"window.c chooses chrome.* without saying why no web standard fits".to_owned()
        ));
        assert!(found.contains(
            &"window.c chooses chrome.notifications, which Notification covers".to_owned()
        ));
    }
}
