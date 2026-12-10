//! The `command:` links of a companion's texts that name the extension, as the docs write them
//! (`workbench.action.openWalkthrough` with `publisher.name#id`, the settings view with
//! `@ext:publisher.name`). Under dev the companions hold what they ask for, so each takes the id of
//! the one that does.

use serde_json::Value;

use crate::tasks::answer::IdCommands;

const SCHEME: &str = "command:";
/// What ends a link's query in Markdown, HTML and JSON.
const QUERY_ENDS: [char; 8] = [')', '"', '\'', '<', '>', ']', '`', '\\'];
/// What comes before an id in a settings filter, and a walkthrough's category, in lower case.
const SETTING_LEADS: [&str; 4] = [":", ",", "%3a", "%2c"];
const CATEGORY_LEADS: [&str; 2] = ["\"", "%22"];
const CATEGORY_MARKS: [&str; 2] = ["#", "%23"];

#[derive(Debug, Clone, Copy)]
enum Asked {
    Walkthrough,
    Settings,
}

/// What the links are rewritten with.
pub(super) struct Links<'a> {
    pub(super) commands: &'a IdCommands,
    /// The hashes of the companions asked for, which a linking one's name holds.
    pub(super) sources: Vec<u64>,
    /// The extension's id.
    pub(super) own: String,
    /// The companion that holds the walkthroughs, and the one that holds the settings.
    pub(super) walkthroughs: Option<String>,
    pub(super) settings: Option<String>,
}

fn asked(commands: &IdCommands, name: &str) -> Option<Asked> {
    let is_in = |list: &[String]| list.iter().any(|command| command == name);
    if is_in(&commands.walkthroughs) {
        return Some(Asked::Walkthrough);
    }
    is_in(&commands.settings).then_some(Asked::Settings)
}

/// Where the query of each link that takes an id begins and ends in `text`.
fn queries<'a>(
    commands: &'a IdCommands,
    text: &'a str,
) -> impl Iterator<Item = (usize, usize, Asked)> + 'a {
    text.match_indices(SCHEME).filter_map(move |(found, _)| {
        let from = found + SCHEME.len();
        let rest = text.get(from..)?;
        let (name, query) = rest.split_once('?')?;
        let kind = asked(commands, name)?;
        let start = from + name.len() + 1;
        let length = query
            .find(|next: char| next.is_whitespace() || QUERY_ENDS.contains(&next))
            .unwrap_or(query.len());
        Some((start, start + length, kind))
    })
}

/// Whether `text` holds a link that takes an id.
pub(super) fn mentions(commands: &IdCommands, text: &str) -> bool {
    queries(commands, text).next().is_some()
}

/// Whether the id at `before`..`after` of a lower-cased query is a whole one in its place.
fn is_id_at(kind: Asked, before: &str, after: &str) -> bool {
    match kind {
        Asked::Walkthrough => {
            let is_led =
                before.is_empty() || CATEGORY_LEADS.iter().any(|lead| before.ends_with(lead));
            is_led && CATEGORY_MARKS.iter().any(|mark| after.starts_with(mark))
        }
        Asked::Settings => {
            let goes_on = after
                .starts_with(|next: char| next.is_ascii_alphanumeric() || "._-".contains(next));
            !goes_on && SETTING_LEADS.iter().any(|lead| before.ends_with(lead))
        }
    }
}

impl Links<'_> {
    fn query(&self, kind: Asked, query: &str) -> String {
        let companion = match kind {
            Asked::Walkthrough => self.walkthroughs.as_deref(),
            Asked::Settings => self.settings.as_deref(),
        };
        let Some(companion) = companion else {
            return query.to_owned();
        };
        let lower = query.to_ascii_lowercase();
        let own = self.own.to_ascii_lowercase();
        let mut next = String::with_capacity(query.len());
        let mut copied = 0;
        for (found, _) in lower.match_indices(&own) {
            let end = found + own.len();
            let (Some(before), Some(after)) = (lower.get(..found), lower.get(end..)) else {
                continue;
            };
            if is_id_at(kind, before, after) {
                next.push_str(query.get(copied..found).unwrap_or_default());
                next.push_str(companion);
                copied = end;
            }
        }
        next.push_str(query.get(copied..).unwrap_or_default());
        next
    }

    /// `text` with the companions' ids in its links.
    pub(super) fn text(&self, text: &str) -> String {
        let mut next = String::with_capacity(text.len());
        let mut copied = 0;
        for (start, end, kind) in queries(self.commands, text) {
            let (Some(kept), Some(query)) = (text.get(copied..start), text.get(start..end)) else {
                continue;
            };
            next.push_str(kept);
            next.push_str(&self.query(kind, query));
            copied = end;
        }
        next.push_str(text.get(copied..).unwrap_or_default());
        next
    }

    /// As [`Links::text`], for every string in `value`.
    pub(super) fn value(&self, value: &mut Value) {
        match value {
            Value::String(text) => *text = self.text(text),
            Value::Array(items) => items.iter_mut().for_each(|item| self.value(item)),
            Value::Object(entries) => entries.values_mut().for_each(|item| self.value(item)),
            Value::Null | Value::Bool(_) | Value::Number(_) => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::install::companions::links::{mentions, Links};
    use crate::tasks::answer::IdCommands;

    #[test]
    fn only_the_own_id_in_a_command_that_takes_one_changes() {
        let commands = IdCommands::sample();
        let links = Links {
            commands: &commands,
            sources: Vec::new(),
            own: "Me.sample".to_owned(),
            walkthroughs: Some("Me.sample-hot-w".to_owned()),
            settings: Some("Me.sample-hot-s".to_owned()),
        };
        let walkthrough = "[a](command:workbench.action.openWalkthrough?%22me.sample%23intro%22)";
        assert_eq!(
            links.text(walkthrough),
            "[a](command:workbench.action.openWalkthrough?%22Me.sample-hot-w%23intro%22)"
        );
        let object = r"<a href='command:workbench.action.openWalkthrough?%5B%7B%22category%22%3A%22me.sample%23i%22%7D%5D'>";
        assert!(links.text(object).contains("%22Me.sample-hot-w%23i"));
        let settings =
            "command:workbench.action.openSettings?%22%40ext%3Ame.sample%2Cme.samples%22";
        assert_eq!(
            links.text(settings),
            "command:workbench.action.openSettings?%22%40ext%3AMe.sample-hot-s%2Cme.samples%22"
        );
        let other = "command:sample.run?%22me.sample%23intro%22 and me.sample#intro";
        assert_eq!(links.text(other), other);
        assert!(!mentions(&commands, other) && mentions(&commands, settings));
    }
}
