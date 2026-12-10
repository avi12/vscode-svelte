//! The wire contract: the schema derived from the types is the committed file the TypeScript side
//! generates its names from, and the shared fixtures are lines both sides read the same way.

use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use reqwest::StatusCode;
use schemars::schema_for;

use crate::protocol::{parse, Command, Event, Failure, Head, RequestId};

/// Set to rewrite the committed schema instead of comparing to it.
const UPDATE_VARIABLE: &str = "UPDATE_CONTRACT";

/// The lines of `commands.jsonl`, so a dropped one is noticed.
const COMMAND_FIXTURES: usize = 7;

fn contract(file: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../contract/relay")
        .join(file)
}

fn read(file: &str) -> String {
    fs::read_to_string(contract(file)).unwrap()
}

fn lines(file: &str) -> Vec<String> {
    read(file).lines().map(str::to_owned).collect()
}

#[test]
fn schema_matches_the_committed_contract() {
    let schema = serde_json::json!({
        "command": schema_for!(Command),
        "event": schema_for!(Event),
    });
    if std::env::var_os(UPDATE_VARIABLE).is_some() {
        let mut text = serde_json::to_string_pretty(&schema).unwrap();
        text.push('\n');
        fs::write(contract("relay.schema.json"), text).unwrap();
    }
    // Compared as values: the repository's formatter may lay the committed file out its own way
    let committed: serde_json::Value = serde_json::from_str(&read("relay.schema.json")).unwrap();
    assert_eq!(
        schema, committed,
        "the wire changed: run the tests with {UPDATE_VARIABLE}=1, and update the TypeScript module"
    );
}

#[test]
fn every_command_fixture_parses() {
    let fixtures = lines("commands.jsonl");
    assert_eq!(fixtures.len(), COMMAND_FIXTURES);
    for line in fixtures {
        assert!(parse(&line).is_ok(), "{line}");
    }
}

/// The requests `events.jsonl` has each failure answer.
const UPSTREAM_FAILED: u64 = 3;
const TAKEN_OVER: u64 = 4;
const STALLED: u64 = 5;

/// The event a failure is sent as.
fn failed(id: u64, failure: &Failure) -> Event {
    Event::Error {
        id: RequestId(id),
        message: failure.to_string(),
        reason: Some(failure.reason()),
    }
}

#[test]
fn events_serialize_to_the_fixtures() {
    let id = RequestId(1);
    let events = [
        Event::Head {
            id,
            head: Arc::new(Head {
                status: StatusCode::OK.as_u16(),
                status_text: "OK".into(),
                url: "https://example.com/a".into(),
                is_redirected: false,
                headers: vec![("content-type".into(), "text/plain".into())],
            }),
        },
        Event::Chunk {
            id,
            data: "aGVsbG8=".into(),
        },
        Event::End { id },
        Event::Error {
            id: RequestId(2),
            message: "connection refused".into(),
            reason: None,
        },
        failed(
            UPSTREAM_FAILED,
            &Failure::Upstream("connection refused".into()),
        ),
        failed(TAKEN_OVER, &Failure::TakenOver),
        failed(STALLED, &Failure::Stalled),
    ];
    let written: Vec<String> = events
        .iter()
        .map(|event| serde_json::to_string(event).unwrap())
        .collect();
    assert_eq!(written, lines("events.jsonl"));
}
