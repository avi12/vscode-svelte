//! The manifest's translations, `package.nls.json` and `package.nls.<locale>.json`: what the loader
//! translates the running extension's texts with, and what a companion's title is read from.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use serde_json::{Map, Value};
use vscode_sources::read_jsonc;

use crate::install::manifest::contributed::is_manifest_translation;
use crate::support::names::TRANSLATION_PREFIX;

/// The messages by locale, the default one under the empty name.
pub(in crate::install) type Translations = BTreeMap<String, Map<String, Value>>;

/// The locale a translation file's name carries.
fn locale(file: &str) -> &str {
    file.strip_prefix(TRANSLATION_PREFIX)
        .and_then(|rest| rest.strip_suffix(".json"))
        .map_or("", |rest| rest.trim_start_matches('.'))
}

pub(in crate::install) fn read(root: &Path) -> Translations {
    fs::read_dir(root)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| is_manifest_translation(name))
        .map(|name| (locale(&name).to_owned(), read_jsonc(&root.join(&name))))
        .collect()
}

/// `text` as the default locale has it: a `%key%` takes its message, and one without a message is
/// nothing.
pub(in crate::install) fn resolve<'a>(
    translations: &'a Translations,
    text: &'a str,
) -> Option<&'a str> {
    let Some(key) = text
        .strip_prefix('%')
        .and_then(|rest| rest.strip_suffix('%'))
    else {
        return Some(text);
    };
    let message = translations.get("")?.get(key)?;
    message
        .as_str()
        .or_else(|| message.get("message")?.as_str())
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    use crate::install::manifest::translations::{locale, resolve, Translations};

    #[test]
    fn a_placeholder_takes_the_default_message() {
        let Value::Object(messages) = json!({ "a": "Alpha", "b": { "message": "Beta" } }) else {
            return;
        };
        let translations = Translations::from([(String::new(), messages)]);
        assert_eq!(resolve(&translations, "%a%"), Some("Alpha"));
        assert_eq!(resolve(&translations, "%b%"), Some("Beta"));
        assert_eq!(resolve(&translations, "%c%"), None);
        assert_eq!(resolve(&translations, "Plain"), Some("Plain"));
        assert_eq!(locale("package.nls.he.json"), "he");
        assert_eq!(locale("package.nls.json"), "");
    }
}
