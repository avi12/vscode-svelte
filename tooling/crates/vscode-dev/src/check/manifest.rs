//! What the manifest names that must exist or be well formed, whatever the entrypoints register:
//! contributed files, the kinds of extension host, proposed APIs and workspace capabilities.

use std::fmt::{self, Display, Formatter};
use std::fs;
use std::path::Path;

use rayon::prelude::*;
use serde::Serialize;
use serde_json::Value;
use vscode_sources::{normalize, MANIFEST_FILE};

use crate::support::entries;
use crate::support::error::{Error, Result};
use crate::support::schema;

mod node_types;
#[cfg(test)]
mod tests;
mod types;
mod wiring;

use types::{
    paths, ContainerEntry, Contributes, ExtensionKind, Image, Manifest, Proposal, Supported,
    ViewEntry,
};

/// How serious a problem is: an error fails a build, a warning is printed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Severity {
    Error,
    Warning,
}

impl Display for Severity {
    fn fmt(&self, formatter: &mut Formatter<'_>) -> fmt::Result {
        formatter.write_str(match self {
            Self::Error => "error",
            Self::Warning => "warning",
        })
    }
}

/// One mistake in the manifest.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub(crate) struct Problem {
    pub(crate) severity: Severity,
    pub(crate) message: String,
}

impl Problem {
    fn error(message: String) -> Self {
        Self {
            severity: Severity::Error,
            message,
        }
    }

    fn warning(message: &str) -> Self {
        Self {
            severity: Severity::Warning,
            message: message.to_owned(),
        }
    }
}

/// A file the manifest names, and where.
struct Named<'a> {
    place: String,
    file: &'a str,
}

fn named_files(contributes: &Contributes) -> Vec<Named<'_>> {
    let mut files = Vec::new();
    for (kind, entries) in contributes.file_contributions() {
        files.extend(paths(entries).map(|file| Named {
            place: format!("contributes.{kind}"),
            file,
        }));
    }
    let steps = contributes.walkthroughs.iter().flat_map(|one| &one.steps);
    for media in steps.filter_map(|step| step.media.as_ref()) {
        let pictures: Vec<&str> = match &media.image {
            Some(Image::ByTheme(by_theme)) => by_theme.values().filter_map(Value::as_str).collect(),
            Some(Image::One(picture)) => vec![picture],
            None => Vec::new(),
        };
        let found = media.markdown.as_deref().into_iter().chain(pictures);
        files.extend(found.map(|file| Named {
            place: "a walkthrough step's media".to_owned(),
            file,
        }));
    }
    files
}

/// Whether `file` starts as a URL does.
fn has_scheme(file: &str) -> bool {
    file.split_once(':').is_some_and(|(scheme, _)| {
        scheme.starts_with(|first: char| first.is_ascii_alphabetic())
            && scheme
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || b"+.-".contains(&byte))
    })
}

/// Each file the manifest names inside `root` that is not there, looked for in parallel.
fn missing_files(root: &Path, contributes: &Contributes) -> Vec<Problem> {
    let root = normalize(root);
    named_files(contributes)
        .par_iter()
        .filter(|named| {
            let path = normalize(&root.join(named.file));
            !has_scheme(named.file) && path.starts_with(&root) && !path.exists()
        })
        .map(|Named { place, file }| {
            Problem::error(format!("{place} names {file}, which does not exist"))
        })
        .collect()
}

/// A container with no listed view is not shown, and a view moved into it stays out until one is,
/// so a cold start puts a placeholder where its icon was.
fn container_problems(contributes: &Contributes) -> Vec<Problem> {
    let mut containers: Vec<&ContainerEntry> =
        contributes.views_containers.values().flatten().collect();
    containers.sort_by(|one, other| one.id.cmp(&other.id));
    containers
        .into_iter()
        .filter(|container| {
            !contributes
                .views
                .get(&container.id)
                .is_some_and(|views| views.iter().any(ViewEntry::is_listed))
        })
        .map(|container| {
            Problem::warning(&format!(
                "contributes.viewsContainers: \"{}\" lists no view that is not hidden, so VS Code does not show it until a view is; give it one, even collapsed",
                container.id
            ))
        })
        .collect()
}

fn settings_problems(manifest: &Manifest) -> Vec<Problem> {
    let kinds = manifest
        .extension_kind
        .iter()
        .filter_map(|kind| match kind {
            ExtensionKind::Unknown(name) => Some(Problem::error(format!(
                "extensionKind \"{name}\" is none of ui, workspace, web"
            ))),
            ExtensionKind::UserInterface | ExtensionKind::Workspace | ExtensionKind::Web => None,
        });
    let known = vscode_api::proposal_names();
    let proposals = manifest
        .enabled_api_proposals
        .iter()
        .filter_map(|proposal| match proposal {
            Proposal::Malformed(entry) => Some(Problem::error(format!(
                "enabledApiProposals \"{entry}\" is not a proposal name, optionally with @version"
            ))),
            Proposal::Named(name) if !known.contains(&name.as_str()) => Some(Problem::warning(&format!(
                "enabledApiProposals \"{name}\" is not a proposal of the API snapshot this vscode-svelte was built from, so its members are not in `vscode-svelte/vscode`"
            ))),
            Proposal::Named(_) => None,
        });
    let mut problems: Vec<Problem> = kinds.chain(proposals).collect();
    let is_web_listed = manifest
        .extension_kind
        .iter()
        .any(|kind| matches!(kind, ExtensionKind::Web));
    let is_web_without_entry = manifest.browser.is_none() && is_web_listed;
    if is_web_without_entry {
        problems.push(Problem::warning(
            "extensionKind lists \"web\", but the manifest has no `browser` entry for the web extension host",
        ));
    }
    let is_virtual_unsaid =
        manifest.browser.is_some() && manifest.capabilities.virtual_workspaces.is_none();
    if is_virtual_unsaid {
        problems.push(Problem::warning(
            "`browser` is set, but capabilities.virtualWorkspaces is not: vscode.dev opens virtual workspaces (no disk, no Node), so say `true`, or `false` / `{ \"supported\": \"limited\", \"description\": ... }` with what does not work there",
        ));
    }
    if !manifest.enabled_api_proposals.is_empty() {
        problems.push(Problem::warning(
            "enabledApiProposals: the Marketplace refuses to publish such an extension; run it with --enable-proposed-api",
        ));
    }
    let is_undescribed = manifest
        .capabilities
        .untrusted_workspaces
        .as_ref()
        .is_some_and(|support| {
            !matches!(support.supported, Supported::Whether(true)) && support.description.is_none()
        });
    if is_undescribed {
        problems.push(Problem::error(
            "capabilities.untrustedWorkspaces needs a description when supported is not true"
                .to_owned(),
        ));
    }
    problems
}

/// [`problems`], and with the entrypoints folder, what is wrong between the manifest and its
/// renderers and preview scripts.
pub(crate) fn all_problems(root: &Path, entrypoints: Option<&Path>) -> Result<Vec<Problem>> {
    let mut found = problems(root)?;
    if let Some(folder) = entrypoints {
        found.extend(wiring::problems(root, &entries::discover(folder)));
    }
    Ok(found)
}

/// The mistakes in the manifest of the extension in `root`. `browser` is the build's output, so
/// it is not looked for.
pub(crate) fn problems(root: &Path) -> Result<Vec<Problem>> {
    let file = root.join(MANIFEST_FILE);
    let text = fs::read(&file).map_err(Error::on("cannot read", &file))?;
    let manifest: Manifest = match schema::from_json(&text) {
        Ok(manifest) => manifest,
        Err(reason) => {
            return Ok(vec![Problem::error(format!("{MANIFEST_FILE}: {reason}"))]);
        }
    };
    let mut found = missing_files(root, &manifest.contributes);
    found.extend(settings_problems(&manifest));
    found.extend(container_problems(&manifest.contributes));
    found.extend(node_types::problem(root, &manifest));
    Ok(found)
}
