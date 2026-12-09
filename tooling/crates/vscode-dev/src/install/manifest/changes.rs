//! What a changed key of the installed manifest comes to under dev: applied live, or said in one
//! line, since nothing here ever reloads a window.

use serde_json::Value;

use crate::install::manifest::Manifest;
use crate::support::names::key;

/// The keys VS Code does not read of a running extension: the package manager, the store or the
/// dev loop does, so a change of one needs nothing from the window.
const UNREAD: [&str; 27] = [
    "dependencies",
    "devDependencies",
    "peerDependencies",
    "optionalDependencies",
    "bundleDependencies",
    "bundledDependencies",
    "scripts",
    "overrides",
    "trustedDependencies",
    "workspaces",
    "packageManager",
    "files",
    "sideEffects",
    "repository",
    "bugs",
    "homepage",
    "license",
    "author",
    "contributors",
    "keywords",
    "badges",
    "qna",
    "sponsor",
    "preview",
    "pricing",
    "markdown",
    "vscodeSvelte",
];
/// How Node resolves the host modules, which a new module runner reads again.
const RESOLUTION: [&str; 3] = ["type", "imports", "exports"];
/// The keys the running extension takes live: through its description, which the loader writes,
/// the listing the loader refreshes, or the companions.
const APPLIED: [&str; 14] = [
    key::DISPLAY_NAME,
    "description",
    key::ICON,
    "categories",
    "galleryBanner",
    key::VERSION,
    "engines",
    "extensionDependencies",
    "extensionPack",
    "l10n",
    key::MAIN,
    key::NAME,
    key::PUBLISHER,
    key::METADATA,
];
const BROWSER: &str = "browser";
const EXTENSION_KIND: &str = "extensionKind";
const TRUST: &str = "untrustedWorkspaces";
const VIRTUAL: &str = "virtualWorkspaces";

/// What [`compare`] found.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct Changes {
    /// Whether VS Code reads something else now, which dates its cache of manifests.
    pub(crate) is_read_changed: bool,
    /// Whether the host modules resolve differently, so they start anew.
    pub(crate) is_resolution_changed: bool,
    /// What the developer is told, one line each.
    pub(crate) notices: Vec<String>,
}

fn changed_keys<'a>(before: &'a Manifest, after: &'a Manifest) -> Vec<&'a str> {
    let added = after.keys().filter(|name| !before.contains_key(*name));
    before
        .keys()
        .chain(added)
        .filter(|name| before.get(*name) != after.get(*name))
        .map(String::as_str)
        .collect()
}

/// Whether VS Code's own trust or virtual workspace answer differs.
fn is_support_changed(before: Option<&Value>, after: Option<&Value>) -> bool {
    let read = |capabilities: Option<&Value>| {
        let trust = capabilities.and_then(|found| found.get(TRUST)?.get("supported").cloned());
        let virtual_support = capabilities.and_then(|found| found.get(VIRTUAL).cloned());
        (trust, virtual_support)
    };
    read(before) != read(after)
}

/// The line a change of `name` is told with, if it is told at all.
fn notice(name: &str, before: &Manifest, after: &Manifest, is_lazy: bool) -> Option<String> {
    match name {
        EXTENSION_KIND => Some(format!(
            "{name}: VS Code picks the extension host when it adds the extension; reload the window"
        )),
        BROWSER => (before.contains_key(name) != after.contains_key(name)).then(|| {
            format!("{name}: the web extension host reads it when it adds the extension; restart dev and reload the window")
        }),
        key::API_PROPOSALS => after.contains_key(name).then(|| {
            format!("{name}: the extension's code can call it now; a contribution VS Code gates on it needs VS Code started with --enable-proposed-api")
        }),
        key::CAPABILITIES => is_support_changed(before.get(name), after.get(name)).then(|| {
            format!("{name}: dev emulates it; VS Code's own trust banner and enablement follow at the next window")
        }),
        key::ACTIVATION_EVENTS => is_lazy.then(|| {
            format!("{name}: lazy activation reads them when the window loads; reload to try them")
        }),
        _ => {
            let is_quiet = UNREAD.contains(&name)
                || RESOLUTION.contains(&name)
                || APPLIED.contains(&name);
            (!is_quiet).then(|| {
                format!("{name}: VS Code reads it when the window loads; reload to apply it")
            })
        }
    }
}

/// What differs between the installed manifest `before` and `after`.
pub(super) fn compare(before: &Manifest, after: &Manifest, is_lazy: bool) -> Changes {
    let names = changed_keys(before, after);
    Changes {
        is_read_changed: names.iter().any(|name| {
            let is_activation = *name == key::ACTIVATION_EVENTS && !is_lazy;
            !is_activation && !UNREAD.contains(name)
        }),
        is_resolution_changed: names.iter().any(|name| RESOLUTION.contains(name)),
        notices: names
            .iter()
            .filter_map(|name| notice(name, before, after, is_lazy))
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    use super::{compare, Changes};
    use crate::install::manifest::Manifest;

    fn manifest(value: Value) -> Manifest {
        match value {
            Value::Object(found) => found,
            _ => Manifest::new(),
        }
    }

    fn compared(before: Value, after: Value) -> Changes {
        compare(&manifest(before), &manifest(after), false)
    }

    #[test]
    fn package_and_store_keys_say_nothing_and_leave_the_cache() {
        let after = json!({ "keywords": ["a"], "repository": "r", "overrides": {} });
        assert_eq!(compared(json!({}), after), Changes::default());
    }

    #[test]
    fn what_applies_live_dates_the_cache_without_a_word() {
        let after = json!({ "displayName": "New", "extensionDependencies": ["a.b"] });
        let changes = compared(json!({}), after);
        assert!(changes.is_read_changed);
        assert_eq!(changes.notices, Vec::<String>::new());
    }

    #[test]
    fn what_cannot_apply_is_told_once_per_key() {
        let after = json!({
            "extensionKind": ["ui"],
            "browser": "./web.cjs",
            "capabilities": { "virtualWorkspaces": false },
            "somethingNew": 1
        });
        assert_eq!(compared(json!({}), after).notices.len(), 4);
        let moved = compared(json!({ "browser": "a" }), json!({ "browser": "b" }));
        assert_eq!(moved.notices, Vec::<String>::new());
        let settings = json!({ "capabilities": { "untrustedWorkspaces": { "restrictedConfigurations": ["a"] } } });
        assert_eq!(compared(json!({}), settings).notices, Vec::<String>::new());
    }

    #[test]
    fn resolution_keys_restart_the_host_modules() {
        assert!(compared(json!({}), json!({ "imports": {} })).is_resolution_changed);
    }
}
