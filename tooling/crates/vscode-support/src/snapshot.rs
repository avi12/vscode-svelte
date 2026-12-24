//! TC39's `finished-proposals.md`, read into the list the table is made from.

use crate::data::{Finished, Snapshot};

const SOURCE: &str = "https://github.com/tc39/proposals/blob/main/finished-proposals.md";
const COLUMN: char = '|';

/// The text of each Markdown link of `cell` in place of the link, without the marks of code.
fn plain(cell: &str) -> String {
    let mut text = String::new();
    let mut rest = cell;
    while let Some((before, link)) = rest.split_once('[') {
        text.push_str(before);
        let Some((label, after)) = link.split_once("][") else {
            rest = link;
            continue;
        };
        text.push_str(label);
        rest = after.split_once(']').map_or("", |(_, after)| after);
    }
    text.push_str(rest);
    text.replace('`', "").trim().to_owned()
}

/// The proposal of a row of the table: its name is a link, and its last cell is the year, which a new
/// one may lack.
fn proposal(line: &str) -> Option<(String, Option<u32>)> {
    let row = line.trim().strip_prefix(COLUMN)?.strip_suffix(COLUMN)?;
    let mut cells = row.split(COLUMN);
    let name = cells.next().filter(|cell| cell.contains('['))?;
    let year = cells.next_back().and_then(|cell| cell.trim().parse().ok());
    Some((plain(name), year))
}

/// The finished proposals of `markdown`, which was read on the day `read`. One without a year is in
/// the newest edition.
pub(crate) fn parse(markdown: &str, read: &str) -> Snapshot {
    let found: Vec<_> = markdown.lines().filter_map(proposal).collect();
    let newest = found
        .iter()
        .filter_map(|(_, year)| *year)
        .max()
        .unwrap_or_default();
    Snapshot {
        source: SOURCE.to_owned(),
        read: read.to_owned(),
        finished: found
            .into_iter()
            .map(|(name, year)| Finished {
                name,
                edition: year.unwrap_or(newest),
            })
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use crate::snapshot::parse;

    #[test]
    fn a_row_whose_name_is_a_link_is_a_proposal() {
        let markdown = "\
# Finished Proposals

| Proposal | Author | Year |
| -------- | ------ | ---- |
| [Import Text][import-text] | A | <sub>1</sub> |
| [`Atomics.pause`][pause] | A | <sub>1</sub> | 2027 |
| [`Object.values`/`Object.entries`][values] | B | 2017 |
| [Float16, `Math.f16round`][float16s]            | C | 2025 |

[import-text]: https://example.com
";
        let found: Vec<String> = parse(markdown, "2026-12-23")
            .finished
            .iter()
            .map(|proposal| format!("{}={}", proposal.name, proposal.edition))
            .collect();
        assert_eq!(
            found,
            [
                "Import Text=2027",
                "Atomics.pause=2027",
                "Object.values/Object.entries=2017",
                "Float16, Math.f16round=2025"
            ]
        );
    }
}
