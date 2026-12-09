//! Which signal format the window's running reader reads. The reader announces it in a file beside
//! the signal file (`tooling/contract/signal/reader.json` holds the name and an example), and
//! each write chooses by what the announcement says then: the envelope only from a reader that
//! announced a format that has it and is still running, the older lines otherwise. A reader that
//! predates the announcement leaves none, so it is never sent what it cannot read.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::Deserialize;

/// What follows the signal file's name in the announcement's. Must match `READER_SUFFIX` of
/// `reader-announcement.cjs`.
const READER_FILE_SUFFIX: &str = ".reader";

/// The first announced format that reads the envelope. Must match `READER_FORMAT` of
/// `reader-announcement.cjs`, the newest the reader there reads.
const ENVELOPE_FORMAT: u32 = 2;

/// How a signal is laid out in its file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::session) enum Format {
    /// `name millis`, the options, then the change, one to a line.
    Lines,
    /// One line of JSON.
    Envelope,
}

/// What a running reader says of itself. Other fields are the reader's own.
#[derive(Deserialize)]
struct Announcement {
    format: u32,
    pid: u32,
}

/// Where the reader of `signal_file` announces itself.
fn announcement_file(signal_file: &Path) -> PathBuf {
    let mut name = OsString::from(signal_file.as_os_str());
    name.push(READER_FILE_SUFFIX);
    PathBuf::from(name)
}

/// The format to write for an announcement's `text`, none when there is no announcement. A text
/// that is not an announcement, one from a reader that reads only the older lines, and one from a
/// process that has ended (a window that crashed without withdrawing it) all choose the lines.
fn choose(text: Option<&str>, is_running: impl Fn(u32) -> bool) -> Format {
    let Some(Ok(announcement)) = text.map(serde_json::from_str::<Announcement>) else {
        return Format::Lines;
    };
    let is_envelope_read = announcement.format >= ENVELOPE_FORMAT && is_running(announcement.pid);
    if is_envelope_read {
        return Format::Envelope;
    }
    Format::Lines
}

/// Whether a process with this id runs. Asks the system's own tools, as no unsafe code is allowed
/// to ask it directly; a failure to ask counts as not running, which is the safe answer.
fn is_process_running(pid: u32) -> bool {
    let mut command = if cfg!(windows) {
        let mut tasklist = Command::new("tasklist");
        tasklist.args(["/FI", &format!("PID eq {pid}"), "/NH", "/FO", "CSV"]);
        tasklist
    } else {
        let mut kill = Command::new("kill");
        kill.args(["-0", &pid.to_string()]);
        kill
    };
    command.stdin(Stdio::null()).stderr(Stdio::null());
    let Ok(output) = command.output() else {
        return false;
    };
    if cfg!(windows) {
        // Prints a row, whose id is quoted, only for a process that runs
        return String::from_utf8_lossy(&output.stdout).contains(&format!("\"{pid}\""));
    }
    output.status.success()
}

/// The format to write to `signal_file` now. A file that cannot be read, or is half written, is
/// no announcement.
pub(in crate::session) fn format_for(signal_file: &Path) -> Format {
    let text = std::fs::read_to_string(announcement_file(signal_file)).ok();
    choose(text.as_deref(), is_process_running)
}

#[cfg(test)]
mod tests;
