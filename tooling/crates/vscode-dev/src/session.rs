//! The dev loop: one batch of changes at a time, with what arrives meanwhile queued as the next.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, Sender};

use notify::{RecommendedWatcher, RecursiveMode};
use serde_json::Value;

use crate::check::imports;
use crate::command::Options;
use crate::servers::native::watch_servers;
use crate::servers::pages::PagesServers;
use crate::support::error::{Error, Result};
use crate::tasks::answer::Settings;
use crate::watching::contents::{files_under, Contents};
use crate::watching::debounce::{gather, SETTLE};
use crate::watching::folders::{watch, Folders};

mod deliver;
mod detect;
mod edits;
mod task;

use crate::tasks::PageImports;
use deliver::assets::Assets;
use deliver::side::SideBuilds;
use deliver::successor::{self, Successor};
use deliver::sync::Sync;
use deliver::web::WebBridge;
use detect::batch::{self, Message};
use detect::declared::DeclarationsGate;
use detect::follow::Follow;
use detect::gate::{entrypoints, SyncGate};
use detect::inputs::{dependencies, fingerprint, lockfile_folder, Fingerprint};
use task::{ask_task, Ask, PagesStart};

type Key = (Fingerprint, Vec<PathBuf>);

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
    assets: Assets,
    pages: PagesServers,
    /// Once a source imports what only Vite compiles, Vite serves the pages until `dev` ends.
    page_imports: PageImports,
    web: WebBridge,
    outside: Folders<Message>,
    /// Who takes over, once there is one.
    successor: Option<Successor>,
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

/// Applies changes until another `dev` is to take over, which it returns with the options it takes
/// over with.
fn serve(mut session: Session, messages: &Receiver<Message>) -> Result<(Successor, Options)> {
    while let Some(gathered) = gather(messages, SETTLE) {
        session.apply(&gathered.into_iter().collect());
        if let Some(successor) = session.successor.take() {
            session.pages.close();
            return Ok((successor, session.options));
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
    let found = imports::vite_imports(&options.root, &files_under(&options.root));
    let page_imports = if found.is_empty() {
        PageImports::Served
    } else {
        PageImports::Vite
    };
    let answer = ask_task(&options, None, first, page_imports)?;
    if answer.pages.is_none() {
        return Err(Error::Failed("reading the pages' settings"));
    }
    let is_serving_pages = answer
        .pages
        .as_ref()
        .is_some_and(|pages| pages.command.is_some());
    if let Some(import) = found.first().filter(|_| is_serving_pages) {
        println!("{import}");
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
        page_imports,
        side: SideBuilds::default(),
        assets: Assets::default(),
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
    // What changed since the install, once there is a running folder
    let files = files_under(&session.options.root);
    session
        .assets
        .deliver(&session.options, &session.settings, &files);
    let (successor, options) = serve(session, &messages)?;
    drop((extension, servers));
    successor::run(&successor, &options)
}
