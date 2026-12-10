//! How a name is written as the key of an object and as a property access.

const DEFAULT: &str = "default";

/// Whether `name` is the default export's.
pub(super) fn is_default(name: &str) -> bool {
    name == DEFAULT
}

fn is_identifier(name: &str) -> bool {
    let is_start = |found: char| found.is_alphabetic() || found == '_' || found == '$';
    let mut chars = name.chars();
    chars.next().is_some_and(is_start) && chars.all(|found| is_start(found) || found.is_numeric())
}

fn quoted(name: &str) -> String {
    serde_json::to_string(name).unwrap_or_else(|_| format!("\"{name}\""))
}

/// `name` as the key of an object literal or a pattern.
pub(super) fn key(name: &str) -> String {
    if is_identifier(name) {
        name.to_owned()
    } else {
        quoted(name)
    }
}

/// `name` as a property access: `.name` or `["name"]`.
pub(super) fn access(name: &str) -> String {
    if is_identifier(name) {
        format!(".{name}")
    } else {
        format!("[{}]", quoted(name))
    }
}

#[cfg(test)]
mod tests {
    use crate::install::transpile::names::{access, key};

    #[test]
    fn names_that_are_not_identifiers_are_quoted() {
        assert_eq!(key("a"), "a");
        assert_eq!(key("a-b"), "\"a-b\"");
        assert_eq!(access("default"), ".default");
        assert_eq!(access("a b"), "[\"a b\"]");
    }
}
