//! A manifest that changes while the extension runs: what the install does for each swap.

use std::fs;

use serde_json::{json, Value};

use crate::install::tests::{fixture, loader, sample, Fixture, PORT};
use crate::tasks::answer::CompanionFiles;

type Outcome = Result<(), Box<dyn std::error::Error>>;

fn plan(folder: &std::path::Path) -> Result<Value, Box<dyn std::error::Error>> {
    let names = CompanionFiles::sample();
    let file = folder.join(names.folder).join(names.plan);
    Ok(serde_json::from_slice(&fs::read(file)?)?)
}

fn companions(fixture: &Fixture) -> Result<Vec<Value>, Box<dyn std::error::Error>> {
    let mut found = Vec::new();
    for companion in plan(&fixture.installed)?["extensions"]
        .as_array()
        .into_iter()
        .flatten()
    {
        let folder = companion["location"].as_str().ok_or("no location")?;
        let text = fs::read(std::path::Path::new(folder).join("package.json"))?;
        found.push(serde_json::from_slice(&text)?);
    }
    Ok(found)
}

fn ids_of(plan: &Value) -> Vec<String> {
    plan["extensions"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|companion| companion["id"].as_str().map(str::to_owned))
        .collect()
}

#[test]
fn the_companion_ids_stay_pinned_to_the_first_install_across_renames() -> Outcome {
    let mut manifest = sample();
    manifest["contributes"] = json!({ "commands": [{ "command": "a", "title": "A" }] });
    let fixture = fixture(&manifest)?;
    let mut options = loader(PORT)?;
    options.options["root"] = fixture.root.to_string_lossy().into_owned().into();
    fixture.install_with(&options)?;
    let first = plan(&fixture.installed)?;
    assert_eq!(first["prefix"], "Me.sample-hot-");
    assert_eq!(ids_of(&first).len(), 1);
    manifest["name"] = "renamed".into();
    fixture.write_source(&manifest)?;
    let installed = fixture.install_with(&options)?;
    let renamed = plan(&installed.folder)?;
    assert_eq!(renamed["prefix"], first["prefix"]);
    assert_eq!(ids_of(&renamed), ids_of(&first));
    manifest["name"] = "again".into();
    manifest["publisher"] = "other".into();
    fixture.write_source(&manifest)?;
    let installed = fixture.install_with(&options)?;
    let again = plan(&installed.folder)?;
    assert_eq!(again["prefix"], first["prefix"]);
    assert_eq!(ids_of(&again), ids_of(&first));
    let pinned: Value = serde_json::from_slice(&fs::read(
        installed
            .folder
            .join(CompanionFiles::sample().folder)
            .join("pinned.json"),
    )?)?;
    assert_eq!(pinned, json!({ "publisher": "Me", "name": "sample" }));
    Ok(())
}

#[test]
fn a_rename_installs_a_successor_and_a_rename_back_returns() -> Outcome {
    let fixture = fixture(&sample())?;
    let mut options = loader(PORT)?;
    options.options["root"] = fixture.root.to_string_lossy().into_owned().into();
    fixture.install_with(&options)?;
    let mut manifest = sample();
    manifest["name"] = "renamed".into();
    fixture.write_source(&manifest)?;
    let installed = fixture.install_with(&options)?;
    let successor = fixture.extensions_directory.join("me.renamed-1.0.0");
    assert_eq!(installed.renamed.as_deref(), Some("Me.renamed"));
    assert_eq!(installed.folder, successor);
    let retired = plan(&fixture.installed)?;
    assert_eq!(retired["successor"]["id"], "Me.renamed");
    // The companions stay as they are: the successor holds the same ones
    assert_eq!(ids_of(&retired), ids_of(&plan(&successor)?));
    assert_eq!(fixture.manifest()?["name"], "sample");
    assert_eq!(plan(&successor)?.get("successor"), None);
    assert_eq!(fixture.install_with(&options)?.renamed, None);
    fixture.write_source(&sample())?;
    assert_eq!(fixture.install_with(&options)?.folder, fixture.installed);
    assert_eq!(plan(&fixture.installed)?.get("successor"), None);
    assert_eq!(plan(&successor)?["successor"]["id"], "Me.sample");
    Ok(())
}

#[test]
fn a_moved_main_leaves_the_running_loader_where_it_is() -> Outcome {
    let fixture = fixture(&sample())?;
    fixture.install()?;
    let mut moved = loader(PORT)?;
    moved.main = crate::tasks::answer::CommonJsEntry::try_from("./out/other.cjs".to_owned())?;
    let installed = fixture.install_with(&moved)?;
    assert_eq!(
        installed.entry,
        fixture.installed.join("dist/extension.cjs")
    );
    assert_eq!(fixture.manifest()?["main"], "./dist/extension.cjs");
    assert_eq!(installed.notices, Vec::<String>::new());
    Ok(())
}

#[test]
fn a_new_icon_takes_a_new_name_and_the_refresh_suffix_is_never_kept() -> Outcome {
    let mut manifest = sample();
    manifest["icon"] = "icon.png".into();
    let fixture = fixture(&manifest)?;
    fs::write(fixture.root.join("icon.png"), "one")?;
    fs::write(fixture.root.join("README.md"), "# Read me")?;
    let mut suffixed = manifest.clone();
    suffixed["version"] = "1.0.0-refresh".into();
    fs::write(fixture.installed.join("package.json"), suffixed.to_string())?;
    fixture.install()?;
    let first = fixture.manifest()?;
    assert_eq!(first["version"], "1.0.0");
    let name = first["icon"].as_str().ok_or("no icon")?.to_owned();
    assert_eq!(fs::read_to_string(fixture.installed.join(&name))?, "one");
    assert!(fixture.installed.join("README.md").is_file());
    let before = plan(&fixture.installed)?["presentation"].clone();
    fs::write(fixture.root.join("icon.png"), "two")?;
    fixture.install()?;
    assert_ne!(fixture.manifest()?["icon"], name.as_str());
    assert_ne!(plan(&fixture.installed)?["presentation"], before);
    Ok(())
}

#[test]
fn companions_follow_the_restricted_settings_and_not_the_proposals_or_the_display_name() -> Outcome
{
    let mut manifest = sample();
    manifest["displayName"] = "%title%".into();
    manifest["contributes"] = json!({ "configuration": { "properties": {} } });
    let fixture = fixture(&manifest)?;
    let nls = fixture.root.join("package.nls.json");
    fs::write(&nls, r#"{ "title": "Sample" }"#)?;
    fixture.install()?;
    let first = companions(&fixture)?;
    assert_eq!(first[0]["displayName"], "Sample (dev: configuration)");
    assert_eq!(first[0].get("capabilities"), None);
    assert_eq!(
        plan(&fixture.installed)?["translations"][""]["title"],
        "Sample"
    );
    manifest["capabilities"] = json!({ "untrustedWorkspaces": { "supported": false, "restrictedConfigurations": ["a.b"] } });
    fixture.write_source(&manifest)?;
    let installed = fixture.install()?;
    // The trust banner is what no live change reaches
    assert_eq!(installed.notices.len(), 1);
    let second = companions(&fixture)?;
    assert_ne!(second[0]["name"], first[0]["name"]);
    assert_eq!(
        second[0]["capabilities"]["untrustedWorkspaces"]["restrictedConfigurations"],
        json!(["a.b"])
    );
    // The title is not what the part contributes, so a new one renames no companion
    fs::write(&nls, r#"{ "title": "Renamed" }"#)?;
    fixture.install()?;
    let third = companions(&fixture)?;
    assert_eq!(third[0]["name"], second[0]["name"]);
    assert_eq!(third[0]["displayName"], "Renamed (dev: configuration)");
    Ok(())
}

#[test]
fn typescript_plugins_come_and_go_behind_one_proxy_companion() -> Outcome {
    let mut manifest = sample();
    manifest["contributes"] = json!({ "typescriptServerPlugins": [{ "name": "hints" }] });
    let fixture = fixture(&manifest)?;
    fs::create_dir_all(fixture.root.join("node_modules/hints"))?;
    fs::write(fixture.root.join("node_modules/hints/index.js"), "1")?;
    fixture.install()?;
    let proxy = || -> Result<(Value, Value), Box<dyn std::error::Error>> {
        let companion = plan(&fixture.installed)?["extensions"][0].clone();
        let name = "vscode-svelte-proxy-me-sample";
        let folder = std::path::PathBuf::from(companion["location"].as_str().ok_or("none")?)
            .join("node_modules")
            .join(name);
        assert!(folder.join("index.js").is_file());
        // The entry requires it, so it travels beside the entry
        assert!(folder.join("poll-file.cjs").is_file());
        let list = serde_json::from_slice(&fs::read(folder.join("package.json"))?)?;
        Ok((companion["id"].clone(), list))
    };
    let (id, list) = proxy()?;
    assert_eq!(list["plugins"][0]["name"], "hints");
    assert_eq!(
        plan(&fixture.installed)?["typescriptProxy"],
        json!({ "name": "vscode-svelte-proxy-me-sample", "plugins": ["hints"] })
    );
    manifest["contributes"] = json!({ "typescriptServerPlugins": [] });
    fixture.write_source(&manifest)?;
    fixture.install()?;
    let (kept, list) = proxy()?;
    assert_eq!(kept, id);
    assert_eq!(list["plugins"], json!([]));
    Ok(())
}

#[test]
fn lazy_activation_starts_once_the_companions_were_listed() -> Outcome {
    let mut manifest = sample();
    manifest["contributes"] = json!({ "commands": [{ "command": "sample.run" }] });
    let fixture = fixture(&manifest)?;
    let options = loader(PORT)?;
    let names = CompanionFiles::sample();
    let lazy = || {
        crate::install::install(&crate::install::Install {
            root: &fixture.root,
            extensions_directory: &fixture.extensions_directory,
            loader: &options,
            runtime_folder: crate::install::tests::RUNTIME_FOLDER,
            companion_files: &names,
            is_lazy_activation: true,
        })
    };
    lazy()?;
    assert_eq!(
        fixture.manifest()?["activationEvents"],
        json!(["onStartupFinished"])
    );
    fs::write(
        fixture.installed.join(&names.folder).join(&names.seeded),
        "",
    )?;
    let list = fixture.extensions_directory.join(&names.list);
    let own = json!({ "identifier": { "id": "me.sample" } });
    let other = json!({ "identifier": { "id": "other.one" } });
    fs::write(&list, json!([own, other]).to_string())?;
    let installed = lazy()?;
    assert_eq!(
        fixture.manifest()?["activationEvents"],
        json!(["onCommand:sample.run"])
    );
    assert_eq!(installed.notices, Vec::<String>::new());
    // Not activated by any window, it left the list and came back with its new events
    let listed: Value = serde_json::from_str(&fs::read_to_string(&list)?)?;
    assert_eq!(listed, json!([other, own]));
    Ok(())
}

#[test]
fn package_and_store_keys_ask_for_nothing_and_resolution_keys_restart() -> Outcome {
    let fixture = fixture(&sample())?;
    fixture.install()?;
    let mut manifest = sample();
    manifest["keywords"] = json!(["a"]);
    manifest["repository"] = "r".into();
    fixture.write_source(&manifest)?;
    let quiet = fixture.install()?;
    assert!(!quiet.is_manifest_changed && quiet.notices.is_empty());
    assert!(!quiet.is_resolution_changed);
    manifest["imports"] = json!({ "#a": "./a.js" });
    fixture.write_source(&manifest)?;
    assert!(fixture.install()?.is_resolution_changed);
    Ok(())
}
