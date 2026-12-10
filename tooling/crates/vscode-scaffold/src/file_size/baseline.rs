//! The recorded sizes, and what a measurement breaks of them.

use std::cmp::Reverse;
use std::collections::HashMap;
use std::path::Path;

use serde_json::{Map, Value};

use crate::file_size::{Sizes, BASELINE_PATH};
use crate::{pretty_json, Error, Result};

/// The most code lines a file may have without a record.
pub(super) const LIMIT: usize = 500;

/// How a file broke the ratchet, or that it can tighten it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Verdict {
    Fail { recorded: Option<usize> },
    Shrunk { recorded: usize },
}

#[derive(Debug)]
pub(super) struct Finding<'sizes> {
    pub(super) path: &'sizes str,
    pub(super) size: usize,
    pub(super) verdict: Verdict,
}

fn by_path(sizes: &Sizes) -> HashMap<&str, usize> {
    sizes
        .iter()
        .map(|(path, size)| (path.as_str(), *size))
        .collect()
}

/// Fails a new file over the limit and a recorded file that grew; reports a recorded file that
/// shrank.
pub(super) fn judge<'sizes>(sizes: &'sizes Sizes, baseline: &'sizes Sizes) -> Vec<Finding<'sizes>> {
    let recorded = by_path(baseline);
    let measured = by_path(sizes);
    let failures = sizes.iter().filter_map(|(path, size)| {
        let record = recorded.get(path.as_str()).copied();
        (*size > record.unwrap_or(LIMIT)).then_some(Finding {
            path,
            size: *size,
            verdict: Verdict::Fail { recorded: record },
        })
    });
    let shrunk = baseline.iter().filter_map(|(path, record)| {
        let size = measured.get(path.as_str()).copied().unwrap_or(0);
        (size < *record).then_some(Finding {
            path,
            size,
            verdict: Verdict::Shrunk { recorded: *record },
        })
    });
    failures.chain(shrunk).collect()
}

/// The files over the limit.
pub(super) fn offenders(sizes: Sizes) -> Sizes {
    sizes
        .into_iter()
        .filter(|(_, size)| *size > LIMIT)
        .collect()
}

/// Lowers recorded sizes and drops files now within the limit; never adds or raises one.
pub(super) fn tighten(sizes: &Sizes, baseline: Sizes) -> Sizes {
    let measured = by_path(sizes);
    let lowered = baseline
        .into_iter()
        .map(|(path, recorded)| {
            let size = measured.get(path.as_str()).copied().unwrap_or(0);
            (path, size.min(recorded))
        })
        .collect();
    offenders(lowered)
}

fn parse(text: &str) -> Option<Sizes> {
    let record: Map<String, Value> = serde_json::from_str(text).ok()?;
    record
        .into_iter()
        .map(|(path, value)| {
            let size = usize::try_from(value.as_u64()?).ok()?;
            (!path.is_empty() && size > 0).then_some((path, size))
        })
        .collect()
}

/// The recorded sizes; an error when the file is not a record of sizes.
pub(super) fn read(file: &Path) -> Result<Sizes> {
    parse(&crate::read(file)?).ok_or_else(|| {
        Error::Invalid(format!(
            "{BASELINE_PATH} is malformed: expected positive line counts by path"
        ))
    })
}

/// Writes the sizes largest first, whole or not at all, so a concurrent run never reads half a file.
pub(super) fn write(file: &Path, mut sizes: Sizes) -> Result<()> {
    sizes.sort_by(|left, right| (Reverse(left.1), &left.0).cmp(&(Reverse(right.1), &right.0)));
    let record: Map<String, Value> = sizes
        .into_iter()
        .map(|(path, size)| (path, size.into()))
        .collect();
    let partial = file.with_extension(format!("json.{}.partial", std::process::id()));
    crate::write(&partial, pretty_json(&Value::Object(record))?)?;
    std::fs::rename(&partial, file).map_err(Error::file("cannot replace", file))
}

#[cfg(test)]
mod tests {
    use crate::file_size::baseline::{judge, parse, tighten, Verdict, LIMIT};
    use crate::file_size::Sizes;

    const OVER: usize = LIMIT + 100;
    const FAR_OVER: usize = LIMIT + 300;
    const WITHIN: usize = LIMIT - 100;

    fn sizes(entries: &[(&str, usize)]) -> Sizes {
        entries
            .iter()
            .map(|(path, size)| ((*path).to_owned(), *size))
            .collect()
    }

    fn verdicts(size: usize, baseline: &[(&str, usize)]) -> Vec<Verdict> {
        let found = sizes(&[("a.ts", size)]);
        let recorded = sizes(baseline);
        judge(&found, &recorded)
            .into_iter()
            .map(|finding| finding.verdict)
            .collect()
    }

    #[test]
    fn fails_a_new_file_over_the_limit_not_one_at_it() {
        assert_eq!(verdicts(LIMIT + 1, &[]), [Verdict::Fail { recorded: None }]);
        assert_eq!(verdicts(LIMIT, &[]), []);
    }

    #[test]
    fn fails_a_recorded_file_that_grew_and_reports_one_that_shrank() {
        let recorded = OVER;
        let baseline = [("a.ts", recorded)];
        assert_eq!(
            verdicts(recorded + 1, &baseline),
            [Verdict::Fail {
                recorded: Some(recorded)
            }]
        );
        assert_eq!(
            verdicts(recorded - 1, &baseline),
            [Verdict::Shrunk { recorded }]
        );
    }

    #[test]
    fn tightening_lowers_and_drops_and_never_adds_or_raises() {
        let found = sizes(&[
            ("shrunk.ts", OVER),
            ("fixed.ts", WITHIN),
            ("grown.ts", FAR_OVER + 1),
            ("new.ts", FAR_OVER),
        ]);
        let baseline = sizes(&[
            ("shrunk.ts", FAR_OVER),
            ("fixed.ts", FAR_OVER),
            ("grown.ts", FAR_OVER),
        ]);
        assert_eq!(
            tighten(&found, baseline),
            sizes(&[("shrunk.ts", OVER), ("grown.ts", FAR_OVER)])
        );
    }

    #[test]
    fn takes_positive_line_counts_by_path_only() {
        assert!(parse(r#"{"a.ts": 1}"#).is_some());
        assert!(parse(r#"{"a.ts": 0}"#).is_none());
        assert!(parse("[]").is_none());
    }
}
