//! `PARITY.md`, written from the model alone.

use crate::data::{words, Area, Counterpart, MappedRow, Tier};
use crate::model::{claims_of, status_of, Model, Status};

/// How the report names the command that writes it.
const GENERATOR: &str = "vscode-dev parity";

fn table(head: &[&str], body: &[Vec<String>]) -> String {
    let separator = vec!["---".to_owned(); head.len()];
    let head: Vec<String> = head.iter().map(|cell| (*cell).to_owned()).collect();
    [head, separator]
        .iter()
        .chain(body)
        .map(|cells| format!("| {} |", cells.join(" | ")))
        .collect::<Vec<_>>()
        .join("\n")
}

fn code<'name>(names: impl IntoIterator<Item = &'name str>) -> String {
    names
        .into_iter()
        .map(|name| format!("`{name}`"))
        .collect::<Vec<_>>()
        .join(" ")
}

fn counterpart_of(mapped: &MappedRow) -> String {
    let Some(api) = mapped.row.api.as_deref() else {
        return "none, exposed as is".to_owned();
    };
    let is_chrome = mapped.row.tier == Tier::Chrome;
    if is_chrome {
        format!("`chrome.{api}`")
    } else {
        format!("`{api}`")
    }
}

fn is_plain(mapped: &MappedRow) -> bool {
    mapped.row.tier == Tier::AsIs && mapped.row.why.is_none() && mapped.row.has.is_none()
}

fn namespace_section(namespace: &str, rows: &[&MappedRow]) -> String {
    let body: Vec<Vec<String>> = rows
        .iter()
        .filter(|mapped| !is_plain(mapped))
        .map(|mapped| {
            vec![
                format!("`{}`", mapped.name),
                mapped.row.tier.label().to_owned(),
                counterpart_of(mapped),
                status_of(&mapped.row).label().to_owned(),
                code(claims_of(mapped.row.has.as_deref())),
                mapped.row.why.clone().unwrap_or_default(),
            ]
        })
        .collect();
    let plain = rows
        .iter()
        .filter(|mapped| is_plain(mapped))
        .map(|mapped| mapped.name.as_str())
        .collect::<Vec<_>>();
    let mut parts = vec![format!("### {namespace} ({})", rows.len())];
    if !body.is_empty() {
        let head = [
            "Member",
            "Tier",
            "Counterpart",
            "Status",
            "Exports",
            "Why not higher",
        ];
        parts.push(table(&head, &body));
    }
    if !plain.is_empty() {
        parts.push(format!("None, exposed as is: {}", code(plain)));
    }
    parts.join("\n\n")
}

fn summary_section(model: &Model) -> String {
    let body: Vec<Vec<String>> = Tier::ALL
        .iter()
        .map(|tier| {
            let rows: Vec<_> = model
                .mapping
                .rows
                .iter()
                .filter(|mapped| mapped.row.tier == *tier)
                .collect();
            let counts = Status::ALL.iter().map(|status| {
                let count = rows
                    .iter()
                    .filter(|mapped| status_of(&mapped.row) == *status)
                    .count();
                count.to_string()
            });
            [tier.label().to_owned(), rows.len().to_string()]
                .into_iter()
                .chain(counts)
                .collect()
        })
        .collect();
    let labels: Vec<&str> = Status::ALL.iter().map(|status| status.label()).collect();
    let head = [&["Tier", "Members"][..], &labels].concat();
    table(&head, &body)
}

fn area_status(area: &Area) -> &'static str {
    if area.is_in_progress {
        return Status::InProgress.label();
    }
    if area.has.as_deref().is_some_and(|has| !has.is_empty()) {
        return Status::Implemented.label();
    }
    match area.counterpart {
        Counterpart::Host | Counterpart::Webview => "nothing to add",
        _ => Status::Missing.label(),
    }
}

fn areas_section(model: &Model) -> String {
    let body: Vec<Vec<String>> = model
        .mapping
        .areas
        .iter()
        .enumerate()
        .map(|(index, area)| {
            let globals = model
                .classified
                .iter()
                .filter(|global| global.areas.contains(&index))
                .count();
            vec![
                area.title.clone(),
                globals.to_string(),
                area.counterpart.label().to_owned(),
                code(words(area.members.as_deref())),
                area_status(area).to_owned(),
                area.note.clone().unwrap_or_default(),
            ]
        })
        .collect();
    let head = [
        "Area",
        "Globals",
        "VS Code counterpart",
        "VS Code members",
        "src/web",
        "Note",
    ];
    table(&head, &body)
}

fn exclusions_section(model: &Model) -> String {
    model
        .mapping
        .exclusions
        .iter()
        .enumerate()
        .map(|(index, rule)| {
            let count = model
                .classified
                .iter()
                .filter(|global| global.exclusion == Some(index))
                .count();
            format!("- {}: {count} globals, by `{}`", rule.reason, rule.pattern)
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn chrome_section(model: &Model) -> String {
    let (compared, rest): (Vec<_>, Vec<_>) = model
        .chrome_namespaces
        .iter()
        .partition(|entry| entry.is_started || entry.has_vscode_counterpart());
    let body: Vec<Vec<String>> = compared
        .iter()
        .map(|entry| {
            let counterpart = entry
                .area
                .as_ref()
                .map_or_default(|area| area.counterpart.label());
            let members = entry.area.as_ref().and_then(|area| area.members.as_deref());
            vec![
                format!("`chrome.{}`", entry.namespace),
                counterpart.to_owned(),
                code(words(members)),
                if entry.is_started {
                    format!("{} of {}", entry.implemented, entry.members.len())
                } else {
                    Status::Missing.label().to_owned()
                },
            ]
        })
        .collect();
    let head = [
        "Namespace",
        "VS Code counterpart",
        "VS Code members",
        "src/web members",
    ];
    [
        table(&head, &body),
        format!(
            "No VS Code counterpart and not implemented ({}): {}",
            rest.len(),
            code(rest.iter().map(|entry| entry.namespace.as_str()))
        ),
    ]
    .join("\n\n")
}

fn proposed_section(model: &Model) -> String {
    let body: Vec<Vec<String>> = model
        .mapping
        .proposed
        .proposals
        .iter()
        .map(|proposal| vec![format!("`{}`", proposal.name), proposal.near.clone()])
        .collect();
    table(&["Proposal", "Near"], &body)
}

/// The namespaces in the order the rows list them, once each.
fn namespaces(model: &Model) -> Vec<&str> {
    let mut found: Vec<&str> = Vec::new();
    for mapped in &model.mapping.rows {
        if !found.contains(&mapped.namespace.as_str()) {
            found.push(&mapped.namespace);
        }
    }
    found
}

/// The report.
pub(crate) fn parity(model: &Model) -> String {
    let gaps: Vec<Vec<String>> = model
        .mapping
        .rows
        .iter()
        .filter(|mapped| status_of(&mapped.row) == Status::Missing)
        .map(|mapped| vec![format!("`{}`", mapped.id), counterpart_of(mapped)])
        .collect();
    let sections: Vec<String> = namespaces(model)
        .into_iter()
        .map(|namespace| {
            let rows: Vec<&MappedRow> = model
                .mapping
                .rows
                .iter()
                .filter(|mapped| mapped.namespace == namespace)
                .collect();
            namespace_section(namespace, &rows)
        })
        .collect();
    let mut parts = vec![
        "# Parity: VS Code's API and the web's".to_owned(),
        format!("<!-- Generated by `{GENERATOR}` from scripts/parity/map. Do not edit. -->"),
        "Each VS Code member takes the first that is comparable: a web standard, else `chrome.*`, else VS Code's API as it is.".to_owned(),
        format!(
            "Sources: the installed `@types/vscode` ({} members), TypeScript {} `lib.dom` and `lib.webworker` ({} globals), a snapshot of `@types/chrome` {}.",
            model.members.len(),
            model.typescript_version,
            model.classified.len(),
            model.mapping.snapshot.version
        ),
        "## VS Code members by tier".to_owned(),
        summary_section(model),
        "## Possible but not implemented".to_owned(),
        table(&["Member", "Counterpart"], &gaps),
        "## VS Code to web".to_owned(),
    ];
    parts.extend(sections);
    parts.extend([
        "## Web to VS Code".to_owned(),
        areas_section(model),
        "### Excluded as irrelevant".to_owned(),
        exclusions_section(model),
        "## chrome.* to VS Code".to_owned(),
        chrome_section(model),
        format!(
            "## Proposed APIs ({}, names only)",
            model.mapping.proposed.version
        ),
        proposed_section(model),
    ]);
    format!("{}\n", parts.join("\n\n"))
}
