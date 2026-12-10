//! An edit of the dev servers' Rust sources, vscode-svelte's or the core's, builds them again, and
//! `dev` takes each rebuilt one live. One build runs at a time, with at most one waiting. An edit of
//! what this program links is said too, so it builds itself anew.
//!
//! A server counts as rebuilt only when what it links was edited: cargo unifies the features of the
//! packages one run selects, so a run of other packages than the last one writes a different binary
//! from the same sources.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Sender};
use std::thread;
use std::time::SystemTime;

use notify::{RecommendedWatcher, RecursiveMode};

use crate::support::framework::{self, BUILD_OUTPUT, TOOLING_FOLDER};
use crate::tasks::answer::Servers;
use crate::watching::contents::Contents;
use crate::watching::debounce::{gather, SETTLE};
use crate::watching::folders::{watch, Seen};

mod linked;
mod sources;

use sources::{server_sources, setting_folders, CARGO_FOLDER};

/// The Cargo workspaces the servers are built from, seen from vscode-svelte's folder: its own, and
/// the shared crates beside the repository.
const WORKSPACES: [&str; 2] = [TOOLING_FOLDER, "../intellij-svelte/tooling"];

/// Which servers a build made anew.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct Built {
    pub(crate) is_host_rebuilt: bool,
    pub(crate) is_pages_rebuilt: bool,
    /// Whether what this program is built from differs.
    pub(crate) is_own_changed: bool,
}

fn built_at(file: &Path) -> Option<SystemTime> {
    std::fs::metadata(file).ok()?.modified().ok()
}

fn build(workspace: &Path, servers: &Servers) -> Option<Built> {
    let times = || [&servers.host, &servers.pages].map(|server| built_at(&server.file));
    let [host, pages] = times();
    let status = framework::cargo_release_build(workspace)
        .args(["--package", &servers.host.name])
        .args(["--package", &servers.pages.name])
        // The running loader takes a rebuilt relay by itself, once it holds nothing
        .args(["--package", &servers.relay.name])
        .status();
    if !status.is_ok_and(|found| found.success()) {
        eprintln!("The dev servers did not build, so the running ones stay");
        return None;
    }
    let [next_host, next_pages] = times();
    Some(Built {
        is_host_rebuilt: next_host != host,
        is_pages_rebuilt: next_pages != pages,
        is_own_changed: false,
    })
}

/// What the edit of `changed` means of what cargo wrote: a program that links none of it is the
/// same, whatever cargo did to its file.
fn of_edit(written: Built, servers: &Servers, is_edited: impl Fn(&str) -> bool) -> Built {
    Built {
        is_host_rebuilt: written.is_host_rebuilt && is_edited(&servers.host.name),
        is_pages_rebuilt: written.is_pages_rebuilt && is_edited(&servers.pages.name),
        is_own_changed: is_edited(linked::OWN),
    }
}

fn is_edit(path: &Path) -> bool {
    !path
        .components()
        .any(|part| part.as_os_str() == BUILD_OUTPUT)
}

/// Watches the servers' sources until the watchers are dropped, and sends which servers were built
/// anew.
pub(crate) fn watch_servers<T: Send + 'static>(
    servers: Servers,
    sender: Sender<T>,
    to_message: fn(Built) -> T,
) -> Vec<RecommendedWatcher> {
    let workspaces: Vec<PathBuf> = WORKSPACES
        .iter()
        .map(|workspace| framework::folder().join(workspace))
        .collect();
    let (edits, edited) = mpsc::channel();
    let mut watched = Vec::new();
    for workspace in workspaces.iter().filter(|folder| folder.is_dir()) {
        watched.push((workspace.clone(), RecursiveMode::Recursive));
        // Inside the workspace the recursive watch sees them; the folders above need their own
        for folder in setting_folders(workspace).into_iter().skip(1) {
            let cargo = folder.join(CARGO_FOLDER);
            watched.push((folder, RecursiveMode::NonRecursive));
            if cargo.is_dir() {
                watched.push((cargo, RecursiveMode::NonRecursive));
            }
        }
    }
    let watchers = watched
        .into_iter()
        .filter_map(|(folder, mode)| {
            let found = watch(&folder, mode, edits.clone(), |seen| match seen {
                Seen::Paths(paths) => paths.iter().any(|path| is_edit(path)).then_some(()),
                Seen::Unknown => Some(()),
            });
            found.inspect_err(|error| eprintln!("{error}")).ok()
        })
        .collect();
    let own = framework::folder().join(TOOLING_FOLDER);
    let mut contents = Contents::snapshot(server_sources(&workspaces));
    thread::spawn(move || {
        while gather(&edited, SETTLE).is_some() {
            // A touched file is no edit, so the contents decide
            let changed = contents.replace(server_sources(&workspaces));
            if changed.is_empty() {
                continue;
            }
            let built = build(&own, &servers);
            // Read after the build, which brings the lockfile up to date
            let metadata = linked::metadata(&own);
            let is_edited = |package: &str| {
                let folders = metadata
                    .as_ref()
                    .and_then(|found| linked::folders(found, package));
                linked::is_linked(&changed, &workspaces, folders.as_deref())
            };
            let next = of_edit(built.unwrap_or_default(), &servers, is_edited);
            // A failed build still has this program build itself, which says what is wrong with it
            let is_nothing_to_take = built.is_none() && !next.is_own_changed;
            if is_nothing_to_take {
                continue;
            }
            if sender.send(to_message(next)).is_err() {
                return;
            }
        }
    });
    watchers
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tasks::answer::Server;

    #[test]
    fn a_server_that_links_none_of_the_edit_is_not_rebuilt() {
        let server = |name: &str| Server {
            name: name.to_owned(),
            file: PathBuf::from(name),
        };
        let servers = Servers {
            host: server("host"),
            pages: server("pages"),
            relay: server("relay"),
        };
        let written = Built {
            is_host_rebuilt: true,
            is_pages_rebuilt: true,
            is_own_changed: false,
        };
        let expected = Built {
            is_host_rebuilt: false,
            is_pages_rebuilt: true,
            is_own_changed: false,
        };
        assert_eq!(of_edit(written, &servers, |name| name == "pages"), expected);
    }
}
