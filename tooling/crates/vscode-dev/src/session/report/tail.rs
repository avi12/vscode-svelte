//! Reads the lines appended to the report since the last look.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use crate::session::report::model::Report;

/// Where the last look ended. The first look at a report that is there starts at its end, so one
/// left by an earlier run is not printed again; one made after the first look is read whole.
#[derive(Default)]
pub(super) struct Tail {
    offset: Option<u64>,
}

impl Tail {
    /// The reports appended since the last look. Only whole lines count, and a line that is not a
    /// report is skipped.
    pub(super) fn take(&mut self, file: &Path) -> Vec<Report> {
        let Ok(mut open) = File::open(file) else {
            self.offset.get_or_insert(0);
            return Vec::new();
        };
        let Ok(length) = open.metadata().map(|meta| meta.len()) else {
            return Vec::new();
        };
        let Some(offset) = self.offset else {
            self.offset = Some(length);
            return Vec::new();
        };
        // A shorter file was started anew
        let is_restarted = length < offset;
        let from = if is_restarted { 0 } else { offset };
        if open.seek(SeekFrom::Start(from)).is_err() {
            return Vec::new();
        }
        let mut bytes = Vec::new();
        if (&mut open)
            .take(length - from)
            .read_to_end(&mut bytes)
            .is_err()
        {
            return Vec::new();
        }
        let whole = bytes
            .iter()
            .rposition(|byte| *byte == b'\n')
            .map_or(0, |end| end + 1);
        self.offset = Some(from + u64::try_from(whole).unwrap_or(0));
        bytes
            .get(..whole)
            .map(String::from_utf8_lossy)
            .iter()
            .flat_map(|text| text.lines())
            .filter_map(|line| serde_json::from_str(line).ok())
            .collect()
    }
}
