//! The edits of a text, applied in one pass.

/// What replaces one range of the text.
struct Edit {
    start: usize,
    end: usize,
    text: String,
}

/// An edit whose place is taken before its text is known; see [`Edits::reserve`].
#[derive(Debug, Clone, Copy)]
pub(super) struct Slot(usize);

/// Edits noted while the syntax tree is walked: what opens around a node before its children are
/// visited, what closes after it once they are. Those at one offset are written in the order they
/// were noted, so there an outer opening comes before an inner one, an inner closing before an
/// outer one, and what closes a statement before what opens the next.
#[derive(Default)]
pub(super) struct Edits(Vec<Edit>);

fn offset_of(position: u32) -> usize {
    usize::try_from(position).unwrap_or(usize::MAX)
}

impl Edits {
    /// Puts `text` at `offset`.
    pub(super) fn insert(&mut self, offset: u32, text: impl Into<String>) {
        self.replace(offset, offset, text);
    }

    /// Puts `text` where `start` to `end` was.
    pub(super) fn replace(&mut self, start: u32, end: u32, text: impl Into<String>) {
        self.0.push(Edit {
            start: offset_of(start),
            end: offset_of(end),
            text: text.into(),
        });
    }

    /// Takes the place of an insertion at `offset`, which stays empty unless [`Self::fill`] is
    /// called.
    pub(super) fn reserve(&mut self, offset: u32) -> Slot {
        self.insert(offset, "");
        Slot(self.0.len().saturating_sub(1))
    }

    /// Gives a reserved insertion its text.
    pub(super) fn fill(&mut self, slot: Slot, text: String) {
        if let Some(edit) = self.0.get_mut(slot.0) {
            edit.text = text;
        }
    }

    /// `source` with every edit made.
    pub(super) fn apply(mut self, source: &str) -> String {
        // Stable, so the edits at one offset keep their order
        self.0.sort_by_key(|edit| edit.start);
        let added: usize = self.0.iter().map(|edit| edit.text.len()).sum();
        let mut edited = String::with_capacity(source.len().saturating_add(added));
        let mut position = 0;
        for Edit { start, end, text } in self.0 {
            edited.push_str(source.get(position..start).unwrap_or_default());
            edited.push_str(&text);
            position = end;
        }
        edited.push_str(source.get(position..).unwrap_or_default());
        edited
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// After the third letter.
    const THIRD_END: u32 = 3;

    #[test]
    fn writes_edits_at_one_offset_in_the_order_noted() {
        let mut edits = Edits::default();
        let slot = edits.reserve(1);
        edits.insert(2, ")");
        edits.insert(1, "(");
        edits.insert(2, "]");
        edits.replace(2, THIRD_END, "-");
        edits.fill(slot, "[".to_owned());
        assert_eq!(edits.apply("abcd"), "a[(b)]-d");
    }

    #[test]
    fn leaves_a_slot_that_is_not_filled_empty() {
        let mut edits = Edits::default();
        edits.reserve(1);
        assert_eq!(edits.apply("ab"), "ab");
    }
}
