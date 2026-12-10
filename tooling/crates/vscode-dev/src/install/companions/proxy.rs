//! The TypeScript server plugins, behind one that stays: VS Code restarts tsserver when the list of
//! plugins differs, so one companion contributes a proxy, which loads the extension's plugins from
//! a list beside it and wraps the language service anew when the list differs.

use std::fs;
use std::path::Path;

use serde::Serialize;
use serde_json::{json, Map, Value};

use crate::install::companions::source::{slug, Companion, Source};
use crate::install::companions::split::Part;
use crate::install::files::{copy_if_different, write_if_different};
use crate::install::transpile::write_compiled;
use crate::support::contributions::ContributionKind;
use crate::support::entries::plugin_entry;
use crate::support::error::Result;
use crate::support::framework;
use crate::support::names::{key, COMMON_JS_EXTENSION, TYPESCRIPT_EXTENSION};
use crate::tasks::answer::CompanionFiles;

const PART: &str = "ts-proxy";
/// What tsserver takes from its command line, declared whole so that a plugin of one of them is
/// added without a restart.
const LANGUAGES: [&str; 8] = [
    "typescript",
    "typescriptreact",
    "javascript",
    "javascriptreact",
    "vue",
    "svelte",
    "astro",
    "mdx",
];
/// A plugin with settings of its own is sent them by its name, so it stays under it.
const CONFIG_NAMESPACE: &str = "configNamespace";
/// The proxy's entry, and each plugin's.
const ENTRY: &str = "index.js";
/// The proxy compiled, which [`ENTRY`] hands to tsserver: it takes the factory as `module.exports`
const PROXY_FILE: &str = "proxy.cjs";
const PROXY_FACTORY: &str = "createProxy";
/// What the proxy requires, which sits beside it in the framework as in the companion.
const POLL_MODULE: &str = "poll-file";

/// The plugins that go behind the proxy.
pub(super) struct Proxied {
    plugins: Vec<Value>,
}

/// The proxy's name to tsserver, and those of the plugins behind it.
#[derive(Debug, Serialize)]
pub(super) struct Address {
    name: String,
    plugins: Vec<String>,
}

/// Splits `contributes` into what companions hold directly and the plugins behind the proxy, which
/// is there from the first plugin on, even once none is left.
pub(super) fn take(
    hot: &Path,
    contributes: &Map<String, Value>,
) -> (Map<String, Value>, Option<Proxied>) {
    let kind = ContributionKind::TypeScriptServerPlugins.key();
    let mut held = contributes.clone();
    let declared = held
        .get(kind)
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let (own, plugins): (Vec<Value>, Vec<Value>) = declared
        .into_iter()
        .partition(|plugin| plugin.get(CONFIG_NAMESPACE).is_some());
    if own.is_empty() {
        held.shift_remove(kind);
    } else {
        held.insert(kind.to_owned(), own.into());
    }
    let is_there = fs::read_dir(hot)
        .into_iter()
        .flatten()
        .flatten()
        .any(|entry| entry.file_name().to_string_lossy().starts_with(PART));
    let proxied = (!plugins.is_empty() || is_there).then_some(Proxied { plugins });
    (held, proxied)
}

fn names(plugins: &[Value]) -> impl Iterator<Item = &str> {
    plugins
        .iter()
        .filter_map(|plugin| plugin.get(key::NAME).and_then(Value::as_str))
}

fn languages(plugins: &[Value]) -> Vec<String> {
    let mut languages: Vec<String> = LANGUAGES.map(str::to_owned).to_vec();
    let declared = plugins
        .iter()
        .filter_map(|plugin| plugin.get("languages").and_then(Value::as_array))
        .flatten()
        .filter_map(Value::as_str);
    for language in declared {
        if !languages.iter().any(|one| one == language) {
            languages.push(language.to_owned());
        }
    }
    languages
}

/// Copies the files of the plugin `name`, which its build put in a folder of its own.
fn copy_plugin(root: &Path, folder: &Path, name: &str) -> Result<()> {
    let entry = plugin_entry(name);
    let Some(parent) = Path::new(&entry).parent() else {
        return Ok(());
    };
    let files = fs::read_dir(root.join(parent)).into_iter().flatten();
    for file in files.flatten().filter(|file| file.path().is_file()) {
        let target = folder.join(parent).join(file.file_name());
        copy_if_different(&file.path(), &target)?;
    }
    Ok(())
}

/// Writes the proxy's companion and the list it follows; returns it and what addresses it.
pub(super) fn write(
    source: &Source<'_>,
    proxied: &Proxied,
    files: &CompanionFiles,
) -> Result<(Companion, Address)> {
    let name = slug(&format!(
        "vscode-svelte-proxy-{}-{}",
        source.identity.publisher, source.identity.name
    ));
    let mut contributes = Map::new();
    contributes.insert(
        ContributionKind::TypeScriptServerPlugins.key().to_owned(),
        json!([{
            "name": name,
            "languages": languages(&proxied.plugins),
            "enableForWorkspaceTypeScriptVersions": true
        }]),
    );
    let companion = source.write(Part {
        name: PART.to_owned(),
        contributes,
    })?;
    let folder = companion.location.join("node_modules").join(&name);
    for plugin in names(&proxied.plugins) {
        copy_plugin(source.root, &companion.location, plugin)?;
    }
    // The entry requires the polling helper beside it, so that is copied first
    let module = framework::folder().join(&files.proxy_module);
    write_compiled(
        &module.with_file_name(format!("{POLL_MODULE}.{TYPESCRIPT_EXTENSION}")),
        &folder.join(format!("{POLL_MODULE}.{COMMON_JS_EXTENSION}")),
    )?;
    write_compiled(&module, &folder.join(PROXY_FILE))?;
    write_if_different(
        &folder.join(ENTRY),
        format!("module.exports = require(\"./{PROXY_FILE}\").{PROXY_FACTORY};\n").as_bytes(),
    )?;
    let plugins: Vec<Value> = names(&proxied.plugins)
        .map(|plugin| {
            let entry = companion.location.join(plugin_entry(plugin));
            json!({ "name": plugin, "entry": entry })
        })
        .collect();
    // The proxy follows the list its own package.json holds
    let manifest = json!({
        "name": name,
        "private": true,
        "type": "commonjs",
        "main": ENTRY,
        "plugins": plugins
    });
    write_if_different(
        &folder.join(vscode_sources::MANIFEST_FILE),
        manifest.to_string().as_bytes(),
    )?;
    let address = Address {
        name,
        plugins: names(&proxied.plugins).map(str::to_owned).collect(),
    };
    Ok((companion, address))
}
