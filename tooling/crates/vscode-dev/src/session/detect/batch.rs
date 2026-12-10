//! What the loop is told, and one burst of it taken together.

use std::collections::BTreeSet;
use std::path::PathBuf;

use crate::servers::native::Built;
use crate::session::detect::inputs::is_lockfile;
use crate::watching::folders::Seen;

#[derive(Debug)]
pub(crate) enum Message {
    Source(Seen),
    /// The workspace's lockfile may differ.
    Lockfile,
    Built(Built),
}

pub(crate) fn lockfile_message(seen: Seen) -> Option<Message> {
    let is_about_lockfile = match seen {
        Seen::Paths(paths) => paths.iter().any(|path| is_lockfile(path)),
        Seen::Unknown => true,
    };
    is_about_lockfile.then_some(Message::Lockfile)
}

#[derive(Debug, Default)]
pub(crate) struct Batch {
    pub(crate) paths: BTreeSet<PathBuf>,
    pub(crate) is_unknown: bool,
    pub(crate) is_lockfile: bool,
    pub(crate) built: Built,
}

impl FromIterator<Message> for Batch {
    fn from_iter<Messages: IntoIterator<Item = Message>>(messages: Messages) -> Self {
        let mut batch = Self::default();
        for message in messages {
            match message {
                Message::Source(Seen::Paths(paths)) => batch.paths.extend(paths),
                Message::Source(Seen::Unknown) => batch.is_unknown = true,
                Message::Lockfile => batch.is_lockfile = true,
                Message::Built(built) => {
                    batch.built.is_host_rebuilt |= built.is_host_rebuilt;
                    batch.built.is_pages_rebuilt |= built.is_pages_rebuilt;
                    batch.built.is_own_changed |= built.is_own_changed;
                }
            }
        }
        batch
    }
}
