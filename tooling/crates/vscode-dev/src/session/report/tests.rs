use std::io::Write;

use crate::session::deliver::signal::{Change, RestartReason};
use crate::session::deliver::sync::restart_reason;
use crate::tasks::contract_file;

use crate::session::report::model::{Operation, OperationKind, Report};
use crate::session::report::tail::Tail;

const RUNNING_SECONDS: u64 = 5;
const KINDS: [OperationKind; 5] = [
    OperationKind::Invocation,
    OperationKind::Progress,
    OperationKind::Detached,
    OperationKind::Resource,
    OperationKind::Unknown,
];

fn fixture(file: &str) -> Result<String, Box<dyn std::error::Error>> {
    Ok(std::fs::read_to_string(contract_file(&format!(
        "report/{file}"
    )))?)
}

fn operation(kind: OperationKind) -> Operation {
    Operation {
        name: "job".to_owned(),
        kind,
        origin: "command.job".to_owned(),
        seconds: RUNNING_SECONDS,
    }
}

#[test]
fn the_fixture_lines_print_as_the_expected_lines() -> Result<(), Box<dyn std::error::Error>> {
    let lines = fixture("lines.jsonl")?;
    let printed: Vec<String> = lines
        .lines()
        .filter_map(|line| serde_json::from_str::<Report>(line).ok())
        .filter_map(|report| report.line())
        .collect();
    let expected = fixture("expected.txt")?;
    assert_eq!(printed.join("\n"), expected.trim_end());
    Ok(())
}

#[test]
fn a_host_without_the_operations_field_still_reads() -> Result<(), serde_json::Error> {
    let report: Report = serde_json::from_str(r#"{"event":"swapped"}"#)?;
    assert_eq!(report, Report::Swapped { operations: vec![] });
    Ok(())
}

#[test]
fn every_operation_kind_is_named_in_the_line() {
    for kind in KINDS {
        let line = Report::Swapped {
            operations: vec![operation(kind)],
        }
        .line()
        .unwrap_or_default();
        assert!(line.starts_with("Swapped; 1 operation still running: \"job\" ("));
        assert!(line.ends_with(", started by command.job, 5 s)"));
    }
}

#[test]
fn only_what_is_whole_and_new_is_taken_from_the_report() -> Result<(), Box<dyn std::error::Error>> {
    let folder = tempfile::tempdir()?;
    let file = folder.path().join("signal.report");
    std::fs::write(&file, "{\"event\":\"settled\",\"name\":\"old\"}\n")?;
    let mut tail = Tail::default();
    assert_eq!(tail.take(&file), vec![], "an earlier run's line");
    let mut open = std::fs::OpenOptions::new().append(true).open(&file)?;
    write!(
        open,
        "{{\"event\":\"settled\",\"name\":\"a\"}}\nnot json\n{{\"event\":"
    )?;
    let first = tail.take(&file);
    assert_eq!(first.len(), 1);
    writeln!(open, "\"swapped\"}}")?;
    assert_eq!(
        tail.take(&file),
        vec![Report::Swapped { operations: vec![] }]
    );
    assert_eq!(tail.take(&file), vec![]);
    Ok(())
}

// The never-reload guard: nothing about operations reaches a swap's decisions.

#[test]
fn a_swap_with_running_operations_of_any_kind_stays_a_swap_never_a_restart() {
    let modules = vec!["a.cjs".to_owned()];
    for kind in KINDS {
        let reports = [
            Report::Swapped {
                operations: vec![operation(kind)],
            },
            Report::Settled {
                name: "job".to_owned(),
                kind,
            },
        ];
        // Reading a report yields text only; the decision comes from the change alone
        assert!(reports.iter().all(|report| report.line().is_some()));
        assert_eq!(restart_reason(false, false), None);
        assert_eq!(
            Change::new(&modules, restart_reason(false, false)),
            Change::Swap { modules: &modules }
        );
    }
}

#[test]
fn only_a_requested_or_resolution_change_restarts_whatever_runs() {
    assert_eq!(restart_reason(true, false), Some(RestartReason::Requested));
    assert_eq!(
        restart_reason(false, true),
        Some(RestartReason::ResolutionChanged)
    );
}
