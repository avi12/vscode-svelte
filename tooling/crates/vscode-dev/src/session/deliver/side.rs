//! The bundles beside the host modules and pages, made again when a file one is made from changes.
//! A language server or worker applies by the host modules starting anew, which ends the old
//! process or thread with what owned it. A renderer or preview script is swapped into the open
//! notebook or preview by what `dev` bundles with it, which polls for the version files.

use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};

use rayon::prelude::*;

use crate::command::Options;
use crate::install;
use crate::support::entries::{discover, Entry, EntryKind};
use crate::support::error::Result;
use crate::tasks::answer::{CompanionFiles, Settings};
use crate::tasks::bundle::bundle;
use crate::watching::contents::hash;

/// What the new bundles in the installed copy ask for.
#[derive(Debug, Default, PartialEq, Eq)]
struct Outcome {
    host_run: Vec<String>,
    lines: Vec<String>,
}

/// What to do and say about the `placed` bundles. On `is_first`, a notebook or preview opened
/// before may still run bundles without what swaps them. `loaded` names the plugin entries that
/// were installed before, which tsserver may hold.
fn outcome(placed: &[String], is_first: bool, loaded: &BTreeSet<String>) -> Outcome {
    let mut found = Outcome::default();
    for kind in EntryKind::ALL {
        let files: Vec<&str> = placed
            .iter()
            .filter(|file| EntryKind::of_output(file) == Some(kind))
            .map(String::as_str)
            .collect();
        if files.is_empty() {
            continue;
        }
        if kind.is_run_by_host() {
            found
                .host_run
                .extend(files.iter().map(|file| (*file).to_owned()));
        }
        let is_plugin = kind == EntryKind::TypeScriptPlugin;
        // tsserver keeps the entry it loaded, which swaps the implementation beside it by itself
        let is_entry_kept = is_plugin && files.iter().any(|file| loaded.contains(*file));
        if is_entry_kept {
            // The loader restarts the TypeScript server, and nothing else, for these
            let entries = files.iter().filter(|file| loaded.contains(**file));
            found
                .host_run
                .extend(entries.map(|file| (*file).to_owned()));
        }
        let files = files.join(", ");
        let line = if is_entry_kept {
            format!("Restarting the TypeScript server for: {files}")
        } else if is_plugin {
            format!("Swapping into the TypeScript server: {files}")
        } else if kind.is_run_by_host() {
            format!("Restarting what runs {files}")
        } else if is_first {
            format!("Pending until you reopen what was open before dev: {files}")
        } else {
            format!("Swapping into what is open: {files}")
        };
        found.lines.push(line);
    }
    found
}

/// Whether `file`, from the extension folder, was written for `entry`: a plugin has its folder to
/// itself, and beside the others each file is named after its entry.
fn is_written_for(file: &str, entry: &Entry) -> bool {
    let Some(folder) = Path::new(&entry.output).parent() else {
        return false;
    };
    let is_plugin = entry.kind == EntryKind::TypeScriptPlugin;
    if is_plugin {
        return Path::new(file).starts_with(folder);
    }
    let is_beside = Path::new(file).parent() == Some(folder);
    let is_named = Path::new(file)
        .file_name()
        .and_then(|name| name.to_str())
        .and_then(|name| name.strip_prefix(&entry.name))
        .is_some_and(|rest| rest.starts_with('.'));
    is_beside && is_named
}

/// The hash of each of `files` that can be read.
fn hash_all<'a>(files: impl Iterator<Item = &'a PathBuf>) -> HashMap<PathBuf, u64> {
    let files: Vec<&PathBuf> = files.collect();
    files
        .par_iter()
        .filter_map(|file| Some(((*file).clone(), hash(file)?)))
        .collect()
}

#[derive(Default)]
pub(in crate::session) struct SideBuilds {
    entries: Vec<Entry>,
    /// The files the bundles wrote, from the extension folder.
    written: BTreeSet<String>,
    /// The folders ever written to, which stay this loop's after their entry is deleted.
    folders: BTreeSet<PathBuf>,
    inputs: BTreeSet<PathBuf>,
    /// What each of the inputs held when the bundles were last made, so a save that changed no
    /// byte does not bundle again.
    hashes: HashMap<PathBuf, u64>,
    /// Whether the last attempt failed, which the next change tries again.
    is_stale: bool,
    /// Whether bundles were installed since `dev` started.
    has_installed: bool,
    /// The plugin entries installed since then.
    plugin_entries: BTreeSet<String>,
}

impl SideBuilds {
    /// The files the bundles are made from.
    pub(in crate::session) fn inputs(&self) -> impl Iterator<Item = &PathBuf> {
        self.inputs.iter()
    }

    /// Whether `file` lies in a folder the bundles are written to.
    pub(in crate::session) fn is_output(&self, root: &Path, file: &Path) -> bool {
        file.strip_prefix(root)
            .is_ok_and(|inside| self.folders.iter().any(|folder| inside.starts_with(folder)))
    }

    /// Whether a bundle is made from `file`, and its bytes are not those it was bundled from.
    fn is_edited_input(&self, file: &Path) -> bool {
        self.inputs.contains(file) && hash(file) != self.hashes.get(file).copied()
    }

    /// Deletes what was bundled for the entries that are not among `entries`; returns what of it
    /// the host modules run.
    fn withdraw(
        &mut self,
        options: &Options,
        names: &CompanionFiles,
        entries: &[Entry],
    ) -> Result<Vec<String>> {
        let removed: Vec<&Entry> = self
            .entries
            .iter()
            .filter(|old| !entries.iter().any(|next| next.output == old.output))
            .collect();
        let gone: Vec<String> = self
            .written
            .iter()
            .filter(|file| removed.iter().any(|entry| is_written_for(file, entry)))
            .cloned()
            .collect();
        if gone.is_empty() {
            return Ok(Vec::new());
        }
        let folder =
            install::running_folder(&options.root, &options.extensions_directory, options.is_web)?;
        install::withdraw(&options.root, &folder, &gone, names)?;
        self.written.retain(|file| !gone.contains(file));
        println!("Removed: {}", gone.join(", "));
        Ok(gone
            .into_iter()
            .filter(|file| EntryKind::of_output(file).is_some_and(EntryKind::is_run_by_host))
            .collect())
    }

    fn rebuild(&mut self, options: &Options, names: &CompanionFiles) -> Result<Outcome> {
        // Before the bundles are made, so a save meanwhile is still an edit
        let mut hashes = hash_all(self.inputs.iter());
        let bundled = bundle(&options.root, &self.entries, options.is_web)?;
        self.inputs = bundled.inputs.into_iter().collect();
        let added = self
            .inputs
            .iter()
            .filter(|file| !hashes.contains_key(*file));
        hashes.extend(hash_all(added));
        self.hashes = hashes;
        let folder =
            install::running_folder(&options.root, &options.extensions_directory, options.is_web)?;
        let place = |files| install::place(&options.root, &folder, files, names);
        let placed = place(&bundled.outputs)?;
        let written = bundled.outputs.iter().chain(&bundled.signals);
        self.written.extend(written.cloned());
        // Only now, so nothing is told of a version that is not there yet
        place(&bundled.signals)?;
        let is_first = !std::mem::replace(&mut self.has_installed, true);
        let found = outcome(&placed, is_first, &self.plugin_entries);
        let plugins = self
            .entries
            .iter()
            .filter(|entry| entry.kind == EntryKind::TypeScriptPlugin);
        self.plugin_entries = plugins.map(|entry| entry.output.clone()).collect();
        Ok(found)
    }

    /// Tells the running loader of the bundles the host modules run that are new or deleted.
    fn tell_host(options: &Options, names: &CompanionFiles, files: &[String]) -> Result<()> {
        if files.is_empty() {
            return Ok(());
        }
        let folder =
            install::running_folder(&options.root, &options.extensions_directory, options.is_web)?;
        install::announce(&folder, files, names, &names.bundles)
    }

    /// Bundles again if the entrypoints differ, `changed` holds a source of one, or `is_forced`;
    /// deletes what a deleted one was bundled to; and says what they reach.
    pub(in crate::session) fn update(
        &mut self,
        options: &Options,
        settings: &Settings,
        changed: &[PathBuf],
        is_forced: bool,
    ) {
        let names = &settings.companion_files;
        let entries = discover(&settings.entrypoints_folder);
        let is_needed = is_forced
            || self.is_stale
            || entries != self.entries
            || changed.iter().any(|file| self.is_edited_input(file));
        let mut host_run = self
            .withdraw(options, names, &entries)
            .unwrap_or_else(|error| {
                eprintln!("{error}");
                Vec::new()
            });
        self.entries = entries;
        let outputs = self.entries.iter().map(|entry| Path::new(&entry.output));
        for folder in outputs.filter_map(Path::parent) {
            if !self.folders.contains(folder) {
                self.folders.insert(folder.to_path_buf());
            }
        }
        let is_build_wanted = is_needed && !self.entries.is_empty();
        if is_build_wanted {
            let built = self.rebuild(options, names);
            self.is_stale = built.is_err();
            let found = built.unwrap_or_else(|error| {
                eprintln!("{error}");
                Outcome::default()
            });
            for line in &found.lines {
                println!("{line}");
            }
            host_run.extend(found.host_run);
        }
        // Once, since each announcement replaces the one before
        if let Err(error) = Self::tell_host(options, names, &host_run) {
            eprintln!("{error}");
        }
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;
    use std::fs;

    use crate::command::{Mode, Options};
    use crate::session::deliver::side::{outcome, Outcome, SideBuilds};
    use crate::tasks::answer::Settings;

    #[test]
    fn a_deleted_server_leaves_the_running_folder_and_is_announced(
    ) -> Result<(), Box<dyn std::error::Error>> {
        let base = tempfile::tempdir()?;
        let root = base.path().join("extension");
        let extensions_directory = base.path().join("staged");
        fs::create_dir_all(root.join("entrypoints"))?;
        let manifest = r#"{"name":"one","publisher":"me","version":"0.0.1"}"#;
        fs::write(root.join("package.json"), manifest)?;
        let server = root.join("entrypoints/lint.server.ts");
        fs::write(&server, "console.log(1);")?;
        let options = Options {
            mode: Mode::Develop,
            root: root.clone(),
            extensions_directory: extensions_directory.clone(),
            entrypoints: None,
            is_web: true,
            consent: crate::install::Consent::Withheld,
        };
        let settings = Settings::sample(&root, None);
        let mut side = SideBuilds::default();
        side.update(&options, &settings, &[], false);
        let names = &settings.companion_files;
        let folder = crate::install::running_folder(&root, &extensions_directory, options.is_web)?;
        let bundles = ["out/servers/lint.cjs", "out/servers/lint.cjs.js"];
        assert!(bundles.iter().all(|file| folder.join(file).is_file()));
        let announced = folder.join(&names.folder).join(&names.bundles);
        fs::remove_file(&announced)?;

        fs::remove_file(&server)?;
        side.update(&options, &settings, std::slice::from_ref(&server), false);

        assert!(bundles.iter().all(|file| !folder.join(file).exists()));
        assert!(bundles.iter().all(|file| !root.join(file).exists()));
        assert!(fs::read_to_string(announced)?.contains("out/servers/lint.cjs"));
        assert!(side.is_output(&root, &root.join("out/servers/lint.cjs")));
        Ok(())
    }

    #[test]
    fn a_save_that_changed_no_byte_is_not_an_edit_of_an_input(
    ) -> Result<(), Box<dyn std::error::Error>> {
        let folder = tempfile::tempdir()?;
        let source = folder.path().join("lint.server.ts");
        fs::write(&source, "one")?;
        let mut side = SideBuilds::default();
        side.inputs.insert(source.clone());
        side.hashes = crate::session::deliver::side::hash_all(side.inputs.iter());
        assert!(!side.is_edited_input(&source));
        fs::write(&source, "one")?;
        assert!(!side.is_edited_input(&source));
        fs::write(&source, "two")?;
        assert!(side.is_edited_input(&source));
        fs::remove_file(&source)?;
        assert!(side.is_edited_input(&source));
        assert!(!side.is_edited_input(&folder.path().join("other.ts")));
        Ok(())
    }

    #[test]
    fn names_what_the_host_runs_and_says_what_waits() {
        let placed = [
            "out/servers/lint.cjs",
            "out/preview/math.css",
            "out/renderers/chart.js",
        ]
        .map(str::to_owned);
        let expected = Outcome {
            host_run: vec!["out/servers/lint.cjs".to_owned()],
            lines: [
                "Swapping into what is open: out/renderers/chart.js",
                "Swapping into what is open: out/preview/math.css",
                "Restarting what runs out/servers/lint.cjs",
            ]
            .map(str::to_owned)
            .to_vec(),
        };
        let none = BTreeSet::new();
        assert_eq!(outcome(&placed, false, &none), expected);
        assert_eq!(outcome(&[], true, &none), Outcome::default());
        let entry = "node_modules/hints/index.js".to_owned();
        let line = |loaded: &BTreeSet<String>| {
            outcome(std::slice::from_ref(&entry), false, loaded)
                .lines
                .join("")
        };
        assert!(line(&none).starts_with("Swapping into the TypeScript server"));
        let loaded = BTreeSet::from([entry.clone()]);
        assert!(line(&loaded).starts_with("Restarting the TypeScript server"));
        let kept = outcome(std::slice::from_ref(&entry), false, &loaded);
        assert_eq!(kept.host_run, vec![entry.clone()]);
    }
}
