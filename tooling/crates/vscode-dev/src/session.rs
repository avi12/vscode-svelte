//! The dev loop: one batch of changes at a time, with what arrives meanwhile queued as the next.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, Sender};

use notify::{RecommendedWatcher, RecursiveMode};
use serde_json::Value;

use crate::command::Options;
use crate::install::{stage, Install, Staged};
use crate::servers::native::{watch_servers, Built};
use crate::servers::pages::PagesServers;
use crate::support::error::{Error, Result};
use crate::support::framework;
use crate::tasks::answer::{Answer, Settings};
use crate::tasks::{self, Request};
use crate::watching::contents::{files_under, is_ignored, Contents};
use crate::watching::debounce::{gather, SETTLE};
use crate::watching::folders::{watch, Folders};

mod batch;
mod declared;
mod follow;
mod gate;
mod inputs;
mod side;
mod successor;
mod sync;
mod web;

use batch::{Batch, Message};
use declared::DeclarationsGate;
use follow::Follow;
use gate::{entrypoints, SyncGate};
use inputs::{dependencies, fingerprint, lockfile_folder, Fingerprint};
use side::SideBuilds;
use sync::Sync;
use web::{Stage, WebBridge};

/// vscode-svelte's sources that the dev tasks run, so their edits apply with the next task.
const TASK_SOURCES: [&str; 3] = ["src/cli.ts", "src/commands", "src/shared"];
const TEST_SUFFIX: &str = ".test.ts";

type Key = (Fingerprint, Vec<PathBuf>);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PagesStart {
    Always,
    IfDifferent,
}

/// What the next task is asked.
#[derive(Debug, Clone, Copy, Default)]
struct Ask {
    is_config_read: bool,
    is_declarations_wanted: bool,
    /// Whether to say how the pages' server runs, and whether to start it even if as before.
    pages: Option<PagesStart>,
    sync: Option<Sync>,
}

struct Session {
    options: Options,
    config: Value,
    settings: Settings,
    print: Fingerprint,
    dependencies: Vec<Option<u64>>,
    contents: Contents,
    gate: SyncGate<Key>,
    declarations: DeclarationsGate,
    follow: Follow,
    side: SideBuilds,
    pages: PagesServers,
    web: WebBridge,
    outside: Folders<Message>,
    /// The new build of this program that takes over, once there is one.
    successor: Option<PathBuf>,
}

fn ask_task(options: &Options, config: Option<&Value>, ask: Ask) -> Result<Answer> {
    tasks::run(&Request {
        root: &options.root,
        config,
        is_declarations_wanted: ask.is_declarations_wanted,
        is_pages_wanted: ask.pages.is_some(),
        is_loader_wanted: ask.sync.is_some(),
    })
}

/// The folders to watch besides the extension's own: those of the config files it names, which may
/// lie outside it, and vscode-svelte's own.
fn outside_folders(root: &Path, settings: &Settings) -> Vec<PathBuf> {
    let config_files = [
        Some(&settings.pages_config_file),
        settings.host_config_file.as_ref(),
    ];
    let own = ["src", "scripts"].map(|folder| framework::folder().join(folder));
    let mut folders: Vec<PathBuf> = config_files
        .into_iter()
        .flatten()
        .filter_map(|file| file.parent().map(PathBuf::from))
        .chain(own)
        .chain([framework::own_sources()])
        .filter(|folder| !folder.starts_with(root))
        .collect();
    folders.sort();
    folders.dedup();
    folders
}

fn is_task_source(file: &Path) -> bool {
    let is_test = file
        .to_str()
        .is_some_and(|name| name.ends_with(TEST_SUFFIX));
    !is_test
        && TASK_SOURCES
            .iter()
            .any(|source| file.starts_with(framework::folder().join(source)))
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
    fn bundle_side(&mut self, changed: &[PathBuf], is_forced: bool) {
        self.side
            .update(&self.options, &self.settings, changed, is_forced);
    }

    /// Brings what runs the extension up to date: the installed copy, or the web bridge.
    fn apply_sync(&mut self, answer: &Answer, wanted: Sync) -> bool {
        if !self.options.is_web {
            return sync::sync(&self.options, answer, wanted);
        }
        // The task said why it has none
        let Some(loader) = &answer.loader else {
            return false;
        };
        let staged = stage(&Install {
            root: &self.options.root,
            extensions_dir: &self.options.extensions_dir,
            loader,
            runtime_folder: &answer.settings.runtime_folder,
        });
        let sent = staged.and_then(|staged: Staged| {
            if staged.is_contributions_changed {
                println!("Swapping the changed contributions");
            }
            if staged.is_manifest_changed {
                println!(
                    "Pending until you reload the window: the changed manifest of the extension"
                );
            }
            self.web.send(
                &self.options.root,
                &loader.options,
                wanted.is_restart_needed,
                Stage {
                    folder: &staged.folder,
                    extensions_dir: &self.options.extensions_dir,
                },
            )
        });
        sent.inspect_err(|error| eprintln!("{error}")).is_ok()
    }

    /// Runs the task and takes its answer.
    fn run(&mut self, ask: Ask) -> Result<()> {
        let kept = (!ask.is_config_read).then_some(&self.config);
        let answer = ask_task(&self.options, kept, ask).inspect_err(|_| {
            // The next change tries again, whatever it is
            self.gate.force();
        })?;
        self.take(answer, ask)
    }

    fn take(&mut self, answer: Answer, ask: Ask) -> Result<()> {
        let is_synced = ask
            .sync
            .is_none_or(|wanted| self.apply_sync(&answer, wanted));
        if !is_synced {
            self.gate.force();
        }
        if let Some(declarations) = answer.declarations {
            self.declarations.record(declarations.inputs);
        }
        self.config = answer.config;
        self.settings = answer.settings;
        self.watch_outside();
        let command = answer.pages.and_then(|pages| pages.command);
        let Some((command, start)) = command.zip(ask.pages) else {
            return Ok(());
        };
        let is_unchanged = start == PagesStart::IfDifferent && self.pages.runs(&command);
        if is_unchanged {
            return Ok(());
        }
        self.pages.start(command)
    }

    /// A config file the configuration names now may lie in a folder not watched yet.
    fn watch_outside(&mut self) {
        let folders = outside_folders(&self.options.root, &self.settings);
        let known: Vec<PathBuf> = self.outside.watched().cloned().collect();
        self.outside.update(&folders);
        let added = folders.into_iter().filter(|folder| !known.contains(folder));
        // Seen as they are now, so only a later edit counts
        self.contents.update(added);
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
    fn follow_changes(&mut self) -> (bool, bool) {
        let report = self.follow.changes(&self.options.root, &self.settings);
        for file in &report.public_files {
            self.pages.public_changed(file);
        }
        if report.is_own_change {
            println!("Building vscode-dev anew");
            match successor::build() {
                Ok(Some(program)) => self.successor = Some(program),
                Ok(None) => eprintln!("vscode-dev did not build, so the running one stays"),
                Err(error) => eprintln!("{error}"),
            }
        }
        (
            report.is_pages_settings_change,
            report.is_host_config_change,
        )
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
            self.follow_changes();
            return read;
        }
        let (is_pages_settings_change, is_host_config_change) = self.follow_changes();
        let is_serving = self.pages.is_serving();
        let is_first_page = !is_serving && entrypoints(&self.settings).1;
        // The server reads its settings and bundles each dependency once
        let is_stale = is_serving && (is_dependency_change || is_pages_settings_change);
        let pages = if is_first_page || is_stale {
            Some(PagesStart::Always)
        } else {
            (is_serving && is_task_change).then_some(PagesStart::IfDifferent)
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

    fn apply(&mut self, batch: &Batch) {
        let Built { host, pages } = batch.built;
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
    }
}

fn report(result: Result<()>) {
    if let Err(error) = result {
        eprintln!("{error}");
    }
}

/// The watchers that live as long as the loop: of the extension, and of its workspace's lockfile.
fn watch_extension(root: &Path, sender: &Sender<Message>) -> Result<Vec<RecommendedWatcher>> {
    let mut watchers = vec![watch(
        root,
        RecursiveMode::Recursive,
        sender.clone(),
        |seen| Some(Message::Source(seen)),
    )?];
    if let Some(folder) = lockfile_folder(root).filter(|folder| *folder != root) {
        watchers.push(watch(
            folder,
            RecursiveMode::NonRecursive,
            sender.clone(),
            batch::lockfile_message,
        )?);
    }
    Ok(watchers)
}

/// Applies changes until a new build of this program is to take over, which it returns.
fn serve(mut session: Session, messages: &Receiver<Message>) -> Result<PathBuf> {
    while let Some(gathered) = gather(messages, SETTLE) {
        session.apply(&gathered.into_iter().collect());
        if let Some(program) = session.successor.take() {
            session.pages.close();
            return Ok(program);
        }
    }
    Err(Error::Failed("watching"))
}

/// Develops the extension until the process ends.
pub(crate) fn develop(options: Options) -> Result<()> {
    let (sender, messages) = mpsc::channel();
    // Watched before the first task, so an edit made meanwhile is not missed
    let extension = watch_extension(&options.root, &sender)?;
    let contents = Contents::snapshot(files_under(&options.root));
    let installed = dependencies(&options.root);
    let first = Ask {
        is_config_read: true,
        is_declarations_wanted: true,
        pages: Some(PagesStart::Always),
        sync: Some(Sync {
            is_restart_needed: false,
        }),
    };
    let answer = ask_task(&options, None, first)?;
    if answer.pages.is_none() {
        return Err(Error::Failed("reading the pages' settings"));
    }
    let settings = answer.settings.clone();
    let print = fingerprint(&options.root, &settings.config_file, Fingerprint(None));
    let servers = watch_servers(settings.servers.clone(), sender.clone(), Message::Built);
    let mut declarations = DeclarationsGate::default();
    // Takes the entrypoints the first task read, whose answer names the files
    declarations.is_wanted(&[], entrypoints(&settings).0);
    let mut session = Session {
        declarations,
        config: answer.config.clone(),
        print,
        dependencies: installed,
        contents,
        gate: SyncGate::new((print, entrypoints(&settings).0)),
        follow: Follow::new(&options.root, &settings),
        side: SideBuilds::default(),
        pages: PagesServers::default(),
        web: WebBridge::default(),
        outside: Folders::new(sender, Message::Source),
        successor: None,
        settings,
        options,
    };
    // Bundled before the install, which copies the ones the manifest names
    session.bundle_side(&[], false);
    session.take(answer, first)?;
    let program = serve(session, &messages)?;
    drop((extension, servers));
    successor::run(&program)
}
