//! The report's lines as typed values.

use serde::{Deserialize, Serialize};

/// What kind of in-flight work an operation is. Closed here, with room for the host to add: a kind
/// this build does not know reads as `Unknown`, which prints like any other.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(in crate::session) enum OperationKind {
    /// A command or other call still running.
    Invocation,
    /// A progress notification still shown.
    Progress,
    /// Work started to outlive its caller (`runDetached`).
    Detached,
    /// A held resource: a request body being read, a child process, a watcher.
    Resource,
    #[serde(other)]
    Unknown,
}

impl OperationKind {
    fn label(self) -> &'static str {
        match self {
            Self::Invocation => "invocation",
            Self::Progress => "progress",
            Self::Detached => "detached",
            Self::Resource => "resource",
            Self::Unknown => "other",
        }
    }
}

/// One operation of the host.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(in crate::session) struct Operation {
    pub(in crate::session) name: String,
    pub(in crate::session) kind: OperationKind,
    /// What started it: a command id, a module.
    pub(in crate::session) origin: String,
    /// How long it has run.
    pub(in crate::session) seconds: u64,
}

/// One line of the report.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "event", rename_all = "snake_case")]
pub(in crate::session) enum Report {
    /// A swap applied; the operations it left running.
    Swapped {
        #[serde(default)]
        operations: Vec<Operation>,
    },
    /// An operation ended, so what it kept of the old module is released.
    Settled {
        name: String,
        #[serde(default = "unknown_kind")]
        kind: OperationKind,
    },
    /// An operation ran past `maxOperationMinutes` and was aborted.
    CutOff { name: String },
    /// An event of a newer host.
    #[serde(other)]
    Unknown,
}

fn unknown_kind() -> OperationKind {
    OperationKind::Unknown
}

impl Report {
    /// The line to print, none for an event that says nothing here.
    pub(in crate::session) fn line(&self) -> Option<String> {
        match self {
            Self::Swapped { operations } if operations.is_empty() => Some("Swapped".to_owned()),
            Self::Swapped { operations } => {
                let noun = if operations.len() == 1 {
                    "operation"
                } else {
                    "operations"
                };
                let listed: Vec<String> = operations
                    .iter()
                    .map(|operation| {
                        format!(
                            "\"{}\" ({}, started by {}, {} s)",
                            operation.name,
                            operation.kind.label(),
                            operation.origin,
                            operation.seconds
                        )
                    })
                    .collect();
                Some(format!(
                    "Swapped; {} {noun} still running: {}",
                    operations.len(),
                    listed.join(", ")
                ))
            }
            Self::Settled { name, .. } => Some(format!(
                "Operation \"{name}\" finished; old module released"
            )),
            Self::CutOff { name } => {
                Some(format!("Cut off: \"{name}\" ran past maxOperationMinutes"))
            }
            Self::Unknown => None,
        }
    }
}
