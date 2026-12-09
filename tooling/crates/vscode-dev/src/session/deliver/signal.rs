//! The signal the running loader takes from the file beside the installed entry: what it is called,
//! the loader options as they are now, and for a changed runtime whether its modules swap or the
//! host modules restart. Two formats are written by turns, so a loader that reads only the older
//! one never sees a file it cannot read; the shared fixtures in `tooling/contract/signal` hold both.

use serde::Serialize;
use serde_json::Value;

use crate::support::error::{Error, Result};

/// Whether the file holds the envelope, which the loader's reader accepts since it learned to read
/// it. Stays `false` until the runtime that reads it is the one every running window has: the first
/// signal after a runtime change is read by the runtime that was running before it.
const WRITES_ENVELOPE: bool = false;

/// Why the host modules start anew with a changed runtime.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(in crate::session) enum RestartReason {
    /// The change of the batch needs it whatever else changed.
    Requested,
    /// The installed copy resolves its dependencies differently now.
    ResolutionChanged,
}

/// What a changed runtime asks of the host modules.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub(in crate::session) enum Change<'a> {
    /// The modules named swap into the running ones.
    Swap { modules: &'a [String] },
    /// The host modules start anew.
    Restart {
        reason: RestartReason,
        modules: &'a [String],
    },
}

impl<'a> Change<'a> {
    /// A restart when there is a `reason` for one, a swap otherwise.
    pub(in crate::session) fn new(modules: &'a [String], reason: Option<RestartReason>) -> Self {
        match reason {
            Some(reason) => Self::Restart { reason, modules },
            None => Self::Swap { modules },
        }
    }

    /// The part of the older format's last line that says it.
    fn legacy(&self) -> LegacyChange<'a> {
        match *self {
            Self::Swap { modules } => LegacyChange {
                modules,
                is_restart_needed: false,
            },
            Self::Restart { modules, .. } => LegacyChange {
                modules,
                is_restart_needed: true,
            },
        }
    }
}

/// The last line of the older format.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LegacyChange<'a> {
    modules: &'a [String],
    is_restart_needed: bool,
}

/// One signal.
#[derive(Debug, Serialize)]
pub(in crate::session) struct Signal<'a> {
    pub(in crate::session) name: &'a str,
    pub(in crate::session) millis: u64,
    pub(in crate::session) options: &'a Value,
    /// Only a signal that replaces the runtime has one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(in crate::session) change: Option<Change<'a>>,
}

impl Signal<'_> {
    /// The file's text in the format this program writes.
    pub(in crate::session) fn render(&self) -> Result<String> {
        if WRITES_ENVELOPE {
            return self.envelope();
        }
        self.legacy()
    }

    /// One line of JSON.
    fn envelope(&self) -> Result<String> {
        serde_json::to_string(self).map_err(Error::Encode)
    }

    /// `name millis`, the options, then the change, one to a line.
    fn legacy(&self) -> Result<String> {
        let options = serde_json::to_string(self.options).map_err(Error::Encode)?;
        let mut text = format!("{} {}\n{options}", self.name, self.millis);
        if let Some(change) = &self.change {
            text.push('\n');
            text.push_str(&serde_json::to_string(&change.legacy()).map_err(Error::Encode)?);
        }
        Ok(text)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use crate::tasks::contract_file;

    use super::{Change, RestartReason, Signal};

    const MILLIS: u64 = 1_700_000_000_000;
    const MODULES: [&str; 1] = ["runtime/host/changes/plan.cjs"];

    fn fixture(file: &str) -> Result<String, Box<dyn std::error::Error>> {
        Ok(std::fs::read_to_string(contract_file(&format!(
            "signal/{file}"
        )))?)
    }

    fn cases(modules: &[String]) -> Vec<(&'static str, &'static str, Option<Change<'_>>)> {
        vec![
            ("reconfigure", "reconfigure", None),
            ("replace-swap", "replace", Some(Change::new(modules, None))),
            (
                "replace-restart",
                "replace",
                Some(Change::new(modules, Some(RestartReason::Requested))),
            ),
        ]
    }

    #[test]
    fn writes_each_format_as_its_fixture_reads() -> Result<(), Box<dyn std::error::Error>> {
        let options: Value = serde_json::from_str(r#"{"origin":"http://localhost:5000"}"#)?;
        let modules = MODULES.map(str::to_owned);
        for (case, name, change) in cases(&modules) {
            let signal = Signal {
                name,
                millis: MILLIS,
                options: &options,
                change,
            };
            assert_eq!(
                signal.legacy()?,
                fixture(&format!("{case}.legacy"))?,
                "{case}"
            );
            // As JSON, since a formatter may lay the fixture out over lines
            let written: Value = serde_json::from_str(&signal.envelope()?)?;
            let expected: Value = serde_json::from_str(&fixture(&format!("{case}.json"))?)?;
            assert_eq!(written, expected, "{case}");
        }
        Ok(())
    }

    #[test]
    fn a_restart_is_the_older_formats_restart_flag() {
        let modules = MODULES.map(str::to_owned);
        let flag = |reason| Change::new(&modules, reason).legacy().is_restart_needed;
        assert!(!flag(None));
        assert!(flag(Some(RestartReason::ResolutionChanged)));
    }
}
