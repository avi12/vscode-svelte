//! JSON as a tsconfig may write it: with comments and trailing commas.

use std::path::Path;

use serde::de::DeserializeOwned;

/// Where the scan is.
#[derive(Clone, Copy)]
enum State {
    Code,
    Text,
    Escape,
    LineComment,
    BlockComment,
}

/// `text` without its comments and trailing commas, in one pass.
fn strip(text: &str) -> String {
    let mut plain = String::with_capacity(text.len());
    let mut state = State::Code;
    // Where in `plain` a comma is that nothing but space and comments followed so far
    let mut comma = None;
    let mut characters = text.chars().peekable();
    while let Some(next) = characters.next() {
        state = match state {
            State::Code if next == '/' && characters.next_if_eq(&'/').is_some() => {
                State::LineComment
            }
            State::Code if next == '/' && characters.next_if_eq(&'*').is_some() => {
                State::BlockComment
            }
            State::Code => {
                if let Some(position) = comma.filter(|_| matches!(next, '}' | ']')) {
                    plain.remove(position);
                }
                if !next.is_whitespace() {
                    comma = (next == ',').then_some(plain.len());
                }
                plain.push(next);
                if next == '"' {
                    State::Text
                } else {
                    State::Code
                }
            }
            State::Text => {
                plain.push(next);
                match next {
                    '"' => State::Code,
                    '\\' => State::Escape,
                    _ => State::Text,
                }
            }
            State::Escape => {
                plain.push(next);
                State::Text
            }
            State::LineComment if next == '\n' => {
                plain.push(next);
                State::Code
            }
            State::BlockComment if next == '*' && characters.next_if_eq(&'/').is_some() => {
                State::Code
            }
            comment @ (State::LineComment | State::BlockComment) => comment,
        };
    }
    plain
}

/// What `file` holds as `Parsed`; its default when it is not readable as one.
pub fn read<Parsed: DeserializeOwned + Default>(file: &Path) -> Parsed {
    std::fs::read_to_string(file)
        .ok()
        .and_then(|text| serde_json::from_str(&strip(&text)).ok())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use crate::jsonc::strip;

    #[test]
    fn drops_comments_and_trailing_commas_but_not_what_strings_hold() {
        let text = "{ /* a, */ \"a//\": \"/*,}\\\"\", // b\n \"c\": [1, /* d */ ], }";
        assert_eq!(strip(text), "{  \"a//\": \"/*,}\\\"\", \n \"c\": [1  ] }");
    }
}
