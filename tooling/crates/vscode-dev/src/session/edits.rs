//! One batch of changes: what differs, and what it asks of the pages, the bundles and the task.

use std::path::{Path, PathBuf};

use crate::check::imports;
use crate::servers::native::Built;
use crate::session::deliver::successor::{self, Successor};
use crate::session::deliver::sync::Sync;
use crate::session::detect::batch::Batch;
use crate::session::detect::gate::entrypoints;
use crate::session::detect::inputs::{dependencies, fingerprint};
use crate::session::task::{Ask, PagesStart};
use crate::session::{Key, Session};
use crate::support::error::Result;
use crate::support::framework::{self, CLI_SCRIPT};
use crate::tasks::PageImports;
use crate::watching::contents::{files_under, is_ignored};

/// vscode-svelte's sources that the dev tasks run, so their edits apply with the next task.
const TASK_SOURCES: [&str; 3] = [CLI_SCRIPT, "src/commands", "src/shared"];
const TEST_SUFFIX: &str = ".test.ts";

fn is_task_source(file: &Path) -> bool {
    let is_test = file
        .to_str()
        .is_some_and(|name| name.ends_with(TEST_SUFFIX));
    !is_test
        && TASK_SOURCES
            .iter()
            .any(|source| file.starts_with(framework::folder().join(source)))
}

fn report(result: Result<()>) {
    if let Err(error) = result {
        eprintln!("{error}");
    }
}

impl Session {
    fn key(&self) -> Key {
        (self.print, entrypoints(&self.settings).0)
    }

    /// The sync a batch needs, if any: after a change of the dependencies, or of a bundle the
    /// host modules run, they also start anew.
    fn take_sync(&mut self, is_restart_needed: bool) -> Option<Sync> {
        let key = self.key();
        let is_needed = self.gate.take(key) || is_restart_needed;
        is_needed.then_some(Sync { is_restart_needed })
    }

    /// Brings the bundles beside the host modules up to date.
    pub(super) fn bundle_side(&mut self, changed: &[PathBuf], is_forced: bool) {
        self.side
            .update(&self.options, &self.settings, changed, is_forced);
        // Bundled from folders that may not be watched yet
        self.watch_outside();
    }

    /// The watched files whose contents differ from what was seen.
    fn changed_files(&mut self, batch: &Batch) -> Vec<PathBuf> {
        let watched: Vec<&PathBuf> = std::iter::once(&self.options.root)
            .chain(self.outside.watched())
            .collect();
        if batch.is_unknown {
            self.gate.force();
            let files = watched.into_iter().flat_map(|folder| files_under(folder));
            return self.contents.replace(files);
        }
        let paths = batch.paths.iter().filter(|path| {
            watched.iter().any(|folder| {
                path.strip_prefix(folder)
                    .is_ok_and(|inside| !is_ignored(inside))
            })
        });
        self.contents.update(paths.cloned())
    }

    /// Has open pages fetch the changed public files; returns whether the pages' settings and the
    /// host modules' Vite config changed.
    fn follow_changes(&mut self, changed: &[PathBuf]) -> (bool, bool) {
        let report = self
            .follow
            .changes(&self.options.root, &self.settings, changed);
        for file in &report.public_files {
            self.pages.public_changed(file);
        }
        if let Some(folder) = report.upgraded {
            println!("Handing over to the upgraded vscode-svelte");
            self.successor = Some(Successor::Package(folder));
        }
        (
            report.is_pages_settings_change,
            report.is_host_config_change,
        )
    }

    /// Takes note of an import only Vite compiles among `changed`; returns whether there is one.
    fn note_vite_imports(&mut self, changed: &[PathBuf]) -> bool {
        let found = imports::vite_imports(&self.options.root, changed);
        let Some(import) = found.first() else {
            return false;
        };
        println!("{import}");
        self.page_imports = PageImports::Vite;
        true
    }

    fn apply_edits(&mut self, batch: &Batch) -> Result<()> {
        let mut changed = self.changed_files(batch);
        // What this loop bundles is no edit
        changed.retain(|file| !self.side.is_output(&self.options.root, file));
        let installed = dependencies(&self.options.root);
        let is_dependency_change = installed != self.dependencies;
        self.dependencies = installed;
        // Contents decide: a file a tool only read changes nothing
        let is_nothing = changed.is_empty() && !is_dependency_change && !batch.is_unknown;
        if is_nothing {
            return Ok(());
        }
        // The first import only Vite compiles hands the open pages to it
        let is_vite_new =
            self.page_imports == PageImports::Served && self.note_vite_imports(&changed);
        // Copied before what swaps the host modules, so what runs again reads the new content
        self.assets.deliver(&self.options, &self.settings, &changed);
        for file in &changed {
            self.gate.note(file);
        }
        let is_task_change = changed.iter().any(|file| is_task_source(file));
        if is_task_change {
            self.gate.force();
        }
        let print = fingerprint(&self.options.root, &self.settings.config_file, self.print);
        let is_config_change = print != self.print;
        self.print = print;
        // The bundle is also made with these, which no file of it shows
        if is_config_change || is_task_change || is_dependency_change {
            self.declarations.forget();
        }
        // A changed configuration may name other files, so it is read before they are followed
        if is_config_change {
            self.bundle_side(&changed, true);
            let sync = self.take_sync(is_dependency_change);
            let read = self.run(Ask {
                is_config_read: true,
                // The configuration shapes the bundle
                is_declarations_wanted: true,
                pages: Some(PagesStart::Always),
                sync,
            });
            self.follow_changes(&changed);
            return read;
        }
        let (is_pages_settings_change, is_host_config_change) = self.follow_changes(&changed);
        let is_serving = self.pages.is_serving();
        let is_first_page = !is_serving && entrypoints(&self.settings).1;
        // The server reads its settings and bundles each dependency once
        let is_stale = is_serving && (is_dependency_change || is_pages_settings_change);
        let pages = if is_first_page || is_stale {
            Some(PagesStart::Always)
        } else {
            (is_serving && (is_task_change || is_vite_new)).then_some(PagesStart::IfDifferent)
        };
        let is_forced = is_dependency_change || is_pages_settings_change || is_task_change;
        self.bundle_side(&changed, is_forced);
        // A changed host config changes the loader's options, which starts the host modules anew
        let sync = self.take_sync(is_dependency_change).or_else(|| {
            is_host_config_change.then_some(Sync {
                is_restart_needed: false,
            })
        });
        // The task writes what the entrypoints declare into the manifest, whose change then syncs
        let is_declarations_wanted = self
            .declarations
            .is_wanted(&changed, entrypoints(&self.settings).0);
        let is_idle = pages.is_none() && sync.is_none() && !is_declarations_wanted;
        if is_idle {
            return Ok(());
        }
        self.run(Ask {
            is_config_read: false,
            is_declarations_wanted,
            pages,
            sync,
        })
    }

    /// Builds this program from its changed sources, to hand over to.
    fn build_successor(&mut self) {
        println!("Building vscode-dev anew");
        match successor::build() {
            Ok(Some(program)) => self.successor = Some(Successor::Build(program)),
            Ok(None) => eprintln!("vscode-dev did not build, so the running one stays"),
            Err(error) => eprintln!("{error}"),
        }
    }

    pub(super) fn apply(&mut self, batch: &Batch) {
        let Built { host, pages, own } = batch.built;
        let is_rebuilt = host || pages;
        if is_rebuilt {
            report(self.run(Ask {
                is_config_read: false,
                is_declarations_wanted: false,
                pages: pages.then_some(PagesStart::Always),
                sync: host.then_some(Sync {
                    is_restart_needed: true,
                }),
            }));
        }
        let is_edited = batch.is_unknown || batch.is_lockfile || !batch.paths.is_empty();
        if is_edited {
            report(self.apply_edits(batch));
        }
        // An upgraded package brings its own build
        if own && self.successor.is_none() {
            self.build_successor();
        }
    }
}
