//! What the running host says of a swap: which operations it left running, and when one of them
//! ends. The host appends one JSON object a line to `<signal file>.report` beside the signal
//! file; this loop only reads it and prints, so it can never hold, restart or cut anything. A
//! line it does not know is skipped, and a host that writes none costs nothing: the fixtures in
//! `tooling/contract/report` are the shared contract.

use std::path::{Path, PathBuf};
use std::time::Duration;

use crate::command::Options;
use crate::install;

mod model;
mod tail;

use tail::Tail;

/// Appended to the signal file's name.
const REPORT_FILE_SUFFIX: &str = ".report";
/// How often the report is looked at.
const POLL: Duration = Duration::from_millis(500);

fn report_file(entry_folder: &Path, signal_file: &str) -> PathBuf {
    entry_folder.join(format!("{signal_file}{REPORT_FILE_SUFFIX}"))
}

/// Prints each new line of the host's report, from now on, until the process ends.
pub(super) fn follow(options: &Options, signal_file: &str) {
    let (root, extensions_directory, is_web) = (
        options.root.clone(),
        options.extensions_directory.clone(),
        options.is_web,
    );
    let signal_file = signal_file.to_owned();
    std::thread::spawn(move || {
        let mut tail = Tail::default();
        // Found once and again only when its report is gone, not by reading VS Code's list of
        // extensions twice a second
        let mut found: Option<PathBuf> = None;
        loop {
            std::thread::sleep(POLL);
            let file = found.take().filter(|file| file.exists()).or_else(|| {
                install::running_folder(&root, &extensions_directory, is_web)
                    .ok()
                    .and_then(|folder| install::entry_folder_of(&folder))
                    .map(|folder| report_file(&folder, &signal_file))
            });
            let Some(file) = file else {
                continue;
            };
            let reports = tail.take(&file);
            found = Some(file);
            for report in reports {
                if let Some(line) = report.line() {
                    println!("{line}");
                }
            }
        }
    });
}

#[cfg(test)]
mod tests;
