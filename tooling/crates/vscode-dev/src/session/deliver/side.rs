//! The bundles beside the host modules and pages, made again when a file one is made from changes.
//! A language server or worker applies by the host modules starting anew, which ends the old
//! process or thread with what owned it. A renderer or preview script is swapped into the open
//! notebook or preview by what `dev` bundles with it, which polls for the version files.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use crate::command::Options;
use crate::install;
use crate::support::entries::{discover, Entry, EntryKind};
use crate::support::error::Result;
use crate::tasks::answer::{CompanionFiles, Settings};
use crate::tasks::bundle::bundle;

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
        let files = files.join(", ");
        let line = if is_entry_kept {
            format!("Pending until you run \"TypeScript: Restart TS Server\": {files}")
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

#[derive(Default)]
pub(in crate::session) struct SideBuilds {
    entries: Vec<Entry>,
    inputs: BTreeSet<PathBuf>,
    /// Whether the last attempt failed, which the next change tries again.
    is_stale: bool,
    /// Whether bundles were installed since `dev` started.
    has_installed: bool,
    /// The plugin entries installed since then.
    plugin_entries: BTreeSet<String>,
}

impl SideBuilds {
    /// Whether `file` lies in a folder the bundles are written to.
    pub(in crate::session) fn is_output(&self, root: &Path, file: &Path) -> bool {
        self.entries.iter().any(|entry| {
            let folder = Path::new(&entry.output).parent();
            folder.is_some_and(|folder| file.starts_with(root.join(folder)))
        })
    }

    fn rebuild(&mut self, options: &Options, names: &CompanionFiles) -> Result<Outcome> {
        let bundled = bundle(&options.root, &self.entries, options.is_web)?;
        self.inputs = bundled.inputs.into_iter().collect();
        let folder =
            install::running_folder(&options.root, &options.extensions_dir, options.is_web)?;
        let place = |files| install::place(&options.root, &folder, files, names);
        let placed = place(&bundled.outputs)?;
        // Only now, so nothing is told of a version that is not there yet
        place(&bundled.signals)?;
        let is_first = !std::mem::replace(&mut self.has_installed, true);
        let found = outcome(&placed, is_first, &self.plugin_entries);
        let plugins = self
            .entries
            .iter()
            .filter(|entry| entry.kind == EntryKind::TypeScriptPlugin);
        self.plugin_entries = plugins.map(|entry| entry.output.clone()).collect();
        if !found.host_run.is_empty() {
            install::announce(&folder, &found.host_run, names, &names.bundles)?;
        }
        Ok(found)
    }

    /// Bundles again if the entrypoints differ, `changed` holds a source of one, or `is_forced`;
    /// and says what they reach.
    pub(in crate::session) fn update(
        &mut self,
        options: &Options,
        settings: &Settings,
        changed: &[PathBuf],
        is_forced: bool,
    ) {
        let entries = discover(&settings.entrypoints_folder);
        let is_needed = is_forced
            || self.is_stale
            || entries != self.entries
            || changed.iter().any(|file| self.inputs.contains(file));
        self.entries = entries;
        if !is_needed || self.entries.is_empty() {
            return;
        }
        let built = self.rebuild(options, &settings.companion_files);
        self.is_stale = built.is_err();
        let found = built.unwrap_or_else(|error| {
            eprintln!("{error}");
            Outcome::default()
        });
        for line in &found.lines {
            println!("{line}");
        }
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use crate::session::deliver::side::{outcome, Outcome};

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
        assert!(line(&BTreeSet::from([entry.clone()])).starts_with("Pending until"));
    }
}
