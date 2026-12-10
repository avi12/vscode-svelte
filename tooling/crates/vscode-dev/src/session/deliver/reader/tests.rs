use std::path::Path;

use serde_json::Value;

use crate::tasks::contract_file;

use crate::session::deliver::reader::{
    announcement_file, choose, is_process_running, Announcement, Format, ENVELOPE_FORMAT,
    READER_FILE_SUFFIX,
};

const ALIVE: u32 = 4242;
const ENDED: u32 = 7;
/// How much of an announcement a read in the middle of its write sees.
const WRITTEN_PART: usize = 20;

fn running(pid: u32) -> bool {
    pid == ALIVE
}

fn announcement(format: u32, pid: u32) -> String {
    format!(r#"{{"format":{format},"pid":{pid},"token":"t"}}"#)
}

#[test]
fn chooses_the_format_from_what_the_reader_announced() {
    let cases = [
        ("no file", None, Format::Lines),
        (
            "a reader of the older lines",
            Some(announcement(1, ALIVE)),
            Format::Lines,
        ),
        (
            "a reader of the envelope",
            Some(announcement(2, ALIVE)),
            Format::Envelope,
        ),
        (
            "a later reader",
            Some(announcement(ENVELOPE_FORMAT + 1, ALIVE)),
            Format::Envelope,
        ),
        (
            "an ended process",
            Some(announcement(2, ENDED)),
            Format::Lines,
        ),
        (
            "partly written",
            Some(announcement(2, ALIVE)[..WRITTEN_PART].to_owned()),
            Format::Lines,
        ),
        ("not JSON", Some("garbage".to_owned()), Format::Lines),
        ("empty", Some(String::new()), Format::Lines),
        (
            "a field missing",
            Some(r#"{"format":2}"#.to_owned()),
            Format::Lines,
        ),
        (
            "a wrong type",
            Some(r#"{"format":"2","pid":4242}"#.to_owned()),
            Format::Lines,
        ),
    ];
    for (case, text, expected) in cases {
        assert_eq!(choose(text.as_deref(), running), expected, "{case}");
    }
}

#[test]
fn the_announcement_sits_beside_the_signal_file_by_the_fixtures_name() {
    assert_eq!(
        announcement_file(Path::new("dir/vscode-svelte.signal")),
        Path::new("dir/vscode-svelte.signal.reader")
    );
}

#[test]
fn the_fixture_names_the_file_and_the_format_this_side_reads(
) -> Result<(), Box<dyn std::error::Error>> {
    let fixture: Value = serde_json::from_str(&std::fs::read_to_string(contract_file(
        "signal/reader.json",
    ))?)?;
    assert_eq!(fixture["suffix"], READER_FILE_SUFFIX);
    assert_eq!(fixture["envelopeFormat"], ENVELOPE_FORMAT);
    let example: Announcement = serde_json::from_value(fixture["announcement"].clone())?;
    assert_eq!(example.format, ENVELOPE_FORMAT);
    assert_eq!(
        choose(Some(&fixture["announcement"].to_string()), |pid| pid
            == example.pid),
        Format::Envelope
    );
    Ok(())
}

#[test]
fn asks_the_system_whether_a_process_runs() {
    assert!(is_process_running(std::process::id()));
    // Above the largest id any system hands out
    assert!(!is_process_running(u32::MAX - 1));
}
