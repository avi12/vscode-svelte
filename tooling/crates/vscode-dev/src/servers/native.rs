//! An edit of the dev servers' Rust sources, vscode-svelte's or the core's, builds them again, and
//! `dev` takes each rebuilt one live. One build runs at a time, with at most one waiting.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Sender};
use std::thread;
use std::time::SystemTime;

use notify::{RecommendedWatcher, RecursiveMode};

use crate::support::framework;
use crate::tasks::answer::Servers;
use crate::watching::contents::Contents;
use crate::watching::debounce::{gather, SETTLE};
use crate::watching::folders::{watch, Seen};

mod sources;

use sources::{server_sources, setting_folders, BUILD_OUTPUT, CARGO_FOLDER};

/// The Cargo workspaces the servers are built from, seen from vscode-svelte's folder: its own, and
/// the shared crates beside the repository.
const WORKSPACES: [&str; 2] = ["tooling", "../intellij-svelte/tooling"];

/// Which servers a build made anew.
#[derive(Debug, Clone, Copy, Default)]
pub(crate) struct Built {
    pub(crate) host: bool,
    pub(crate) pages: bool,
}

fn built_at(file: &Path) -> Option<SystemTime> {
    std::fs::metadata(file).ok()?.modified().ok()
}

fn build(workspace: &Path, servers: &Servers) -> Option<Built> {
    let times = || [&servers.host, &servers.pages].map(|server| built_at(&server.file));
    let [host, pages] = times();
    let status = framework::background("cargo")
        .args(["build", "--release"])
        .args(["--package", &servers.host.name])
        .args(["--package", &servers.pages.name])
        // The running loader takes a rebuilt relay by itself, once it holds nothing
        .args(["--package", &servers.relay.name])
        .arg("--target-dir")
        .arg(workspace.join(BUILD_OUTPUT))
        .current_dir(workspace)
        .status();
    if !status.is_ok_and(|found| found.success()) {
        eprintln!("The dev servers did not build, so the running ones stay");
        return None;
    }
    let [next_host, next_pages] = times();
    Some(Built {
        host: next_host != host,
        pages: next_pages != pages,
    })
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
    let own = framework::folder().join("tooling");
    let mut contents = Contents::snapshot(server_sources(&workspaces));
    thread::spawn(move || {
        while gather(&edited, SETTLE).is_some() {
            // A touched file is no edit, so the contents decide
            if contents.replace(server_sources(&workspaces)).is_empty() {
                continue;
            }
            let Some(built) = build(&own, &servers) else {
                continue;
            };
            if sender.send(to_message(built)).is_err() {
                return;
            }
        }
    });
    watchers
}
