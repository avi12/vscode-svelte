use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use serde_json::{json, Value};
use tempfile::TempDir;

use crate::install::{entry_prefix, install, Install, Installed, LoaderChange, RUNTIME_SOURCE};
use crate::support::error::Error;
use crate::support::framework;
use crate::tasks::answer::{CommonJsEntry, CompanionFiles, Loader};
use crate::watching::contents::files_under;

mod live;

const RUNTIME_FOLDER: &str = "vscode-svelte-runtime";
/// The port the dev server of a sample loader serves on, and one it moves to.
const PORT: u16 = 5173;
const MOVED_PORT: u16 = 5000;
const ENTRY_SUFFIX: &str = ");\n";

struct Fixture {
    _base: TempDir,
    root: PathBuf,
    extensions_directory: PathBuf,
    installed: PathBuf,
}

fn sample() -> Value {
    json!({
        "publisher": "Me",
        "name": "sample",
        "version": "1.0.0",
        "main": "./dist/extension.cjs"
    })
}

/// `manifest` as a copy `dev` has installed holds it, which always contributes the Markdown flag.
fn as_installed(manifest: &Value) -> Value {
    let mut installed = manifest.clone();
    installed["contributes"]["markdown.markdownItPlugins"] = true.into();
    installed
}

/// The extension's manifest, in the extension folder and in its installed copy.
fn fixture(manifest: &Value) -> io::Result<Fixture> {
    let base = tempfile::tempdir()?;
    let root = base.path().join("project");
    let extensions_directory = base.path().join("extensions");
    let installed = extensions_directory.join("me.sample-1.0.0");
    fs::create_dir(&root)?;
    fs::create_dir_all(installed.join("dist"))?;
    fs::write(root.join("package.json"), manifest.to_string())?;
    fs::write(
        installed.join("package.json"),
        as_installed(manifest).to_string(),
    )?;
    Ok(Fixture {
        _base: base,
        root,
        extensions_directory,
        installed,
    })
}

fn loader(port: u16) -> Result<Loader, &'static str> {
    Ok(Loader {
        main: CommonJsEntry::try_from("./dist/extension.cjs".to_owned())?,
        options: json!({ "root": "project", "origin": format!("http://localhost:{port}") }),
    })
}

impl Fixture {
    fn install_with(&self, loader: &Loader) -> crate::support::error::Result<Installed> {
        install(&Install {
            root: &self.root,
            extensions_directory: &self.extensions_directory,
            loader,
            runtime_folder: RUNTIME_FOLDER,
            companion_files: &CompanionFiles::sample(),
            is_lazy_activation: false,
        })
    }

    fn install(&self) -> Result<Installed, Box<dyn std::error::Error>> {
        Ok(self.install_with(&loader(PORT)?)?)
    }

    fn runtime(&self) -> PathBuf {
        self.installed.join("dist").join(RUNTIME_FOLDER)
    }

    fn manifest(&self) -> io::Result<Value> {
        let text = fs::read_to_string(self.installed.join("package.json"))?;
        Ok(serde_json::from_str(&text)?)
    }

    fn write_source(&self, manifest: &Value) -> io::Result<()> {
        fs::write(self.root.join("package.json"), manifest.to_string())
    }
}

fn relative_modules(folder: &Path) -> Vec<PathBuf> {
    files_under(folder)
        .into_iter()
        .filter(|file| file.extension().is_some_and(|found| found == "ts"))
        .filter(|file| {
            !file.to_string_lossy().ends_with(".test.ts")
                && !file.to_string_lossy().ends_with(".d.ts")
        })
        .filter_map(|file| file.strip_prefix(folder).ok().map(Path::to_path_buf))
        .collect()
}

#[test]
fn copies_the_runtime_beside_the_entry_which_starts_the_loader(
) -> Result<(), Box<dyn std::error::Error>> {
    let fixture = fixture(&sample())?;
    let installed = fixture.install()?;
    let entry = fixture.installed.join("dist").join("extension.cjs");
    let expected = Installed {
        folder: fixture.installed.clone(),
        entry: entry.clone(),
        is_contributions_changed: true,
        is_manifest_changed: false,
        renamed: None,
        is_resolution_changed: false,
        notices: Vec::new(),
        loader: LoaderChange::NotRunning,
        changed_modules: installed.changed_modules.clone(),
    };
    assert_eq!(installed, expected);
    let source = framework::folder().join(RUNTIME_SOURCE);
    let modules = relative_modules(&source);
    assert!(modules.iter().any(|name| name.starts_with("live")));
    for name in &modules {
        assert!(fixture.runtime().join(name.with_extension("cjs")).is_file());
    }
    let text = fs::read_to_string(entry)?;
    let options = text
        .strip_prefix(&entry_prefix(RUNTIME_FOLDER))
        .and_then(|rest| rest.strip_suffix(ENTRY_SUFFIX))
        .ok_or("not the loader's entry")?;
    assert_eq!(
        serde_json::from_str::<Value>(options)?,
        loader(PORT)?.options
    );
    Ok(())
}

#[test]
fn leaves_the_contributions_to_companions_and_activates_the_extension(
) -> Result<(), Box<dyn std::error::Error>> {
    let mut manifest = sample();
    manifest["contributes"] = json!({ "commands": [{ "command": "sample.run" }] });
    manifest["activationEvents"] = json!(["onUri"]);
    let fixture = fixture(&manifest)?;
    let names = CompanionFiles::sample();
    let list = fixture.extensions_directory.join(names.list);
    fs::write(&list, "[]")?;
    fs::File::options()
        .write(true)
        .open(&list)?
        .set_modified(SystemTime::UNIX_EPOCH)?;
    assert!(fixture.install()?.is_contributions_changed);
    // VS Code reads the changed manifest on the next reload instead of its cached copy
    assert!(fs::metadata(&list)?.modified()? > SystemTime::UNIX_EPOCH + Duration::from_secs(1));
    let mut expected = as_installed(&sample());
    expected["activationEvents"] = json!(["onUri", "onStartupFinished"]);
    assert_eq!(fixture.manifest()?, expected);
    assert!(fixture
        .installed
        .join(names.folder)
        .join(names.plan)
        .is_file());
    Ok(())
}

#[test]
fn holds_the_markdown_plugin_flag_and_the_gated_contributions_and_no_other_contribution(
) -> Result<(), Box<dyn std::error::Error>> {
    let fixture = fixture(&sample())?;
    fixture.install()?;
    let kept = json!({ "markdown.markdownItPlugins": true });
    let mut manifest = sample();
    manifest["contributes"] = json!({
        "markdown.markdownItPlugins": true,
        "chatSessions": [{ "type": "sample" }],
        "languageModelChatProviders": [{ "vendor": "sample" }],
        "commands": [{ "command": "sample.run" }]
    });
    fixture.write_source(&manifest)?;
    // A window started with the extension in `argv.json` registers them as it loads, so the
    // installed manifest holds them as well as the carrier companion
    assert!(fixture.install()?.is_manifest_changed);
    assert_eq!(
        fixture.manifest()?["contributes"],
        json!({
            "markdown.markdownItPlugins": true,
            "chatSessions": [{ "type": "sample" }],
            "languageModelChatProviders": [{ "vendor": "sample" }]
        })
    );
    manifest["contributes"]["commands"] = json!([]);
    fixture.write_source(&manifest)?;
    assert!(!fixture.install()?.is_manifest_changed);
    fixture.write_source(&sample())?;
    assert!(fixture.install()?.is_manifest_changed);
    assert_eq!(fixture.manifest()?["contributes"], kept);
    Ok(())
}

#[test]
fn keeps_the_installed_version_and_what_vs_code_added() -> Result<(), Box<dyn std::error::Error>> {
    let fixture = fixture(&sample())?;
    let mut installed = sample();
    installed["__metadata"] = json!({ "id": "x" });
    fs::write(
        fixture.installed.join("package.json"),
        installed.to_string(),
    )?;
    let mut source = sample();
    source["version"] = "2.0.0".into();
    source["description"] = "new".into();
    fixture.write_source(&source)?;
    assert!(fixture.install()?.is_manifest_changed);
    let mut expected = as_installed(&source);
    expected["version"] = "1.0.0".into();
    expected["activationEvents"] = json!(["onStartupFinished"]);
    expected["__metadata"] = json!({ "id": "x" });
    assert_eq!(fixture.manifest()?, expected);
    Ok(())
}

#[test]
fn a_repeated_install_reports_only_what_differs() -> Result<(), Box<dyn std::error::Error>> {
    let fixture = fixture(&sample())?;
    fixture.install()?;
    let repeated = fixture.install()?;
    assert!(!repeated.is_manifest_changed);
    assert_eq!(repeated.loader, LoaderChange::Same);
    let mut manifest = sample();
    manifest["contributes"] = json!({ "snippets": [{ "path": "./snippets.json" }] });
    fixture.write_source(&manifest)?;
    fs::write(fixture.root.join("snippets.json"), "{}")?;
    let added = fixture.install()?;
    // The loader swaps contributions, so neither asks for a reload
    assert!(added.is_contributions_changed && !added.is_manifest_changed);
    assert_eq!(
        fs::read_to_string(fixture.installed.join("snippets.json"))?,
        "{}"
    );
    fs::write(fixture.root.join("snippets.json"), r#"{ "a": {} }"#)?;
    let edited = fixture.install()?;
    assert!(edited.is_contributions_changed && !edited.is_manifest_changed);
    // Neither a dependency nor a new version asks VS Code to reload
    manifest["version"] = "9.0.0".into();
    manifest["dependencies"] = json!({ "vite": "8" });
    fixture.write_source(&manifest)?;
    assert!(!fixture.install()?.is_manifest_changed);
    Ok(())
}

#[test]
fn copies_the_translations_of_the_manifest_and_the_l10n_bundles(
) -> Result<(), Box<dyn std::error::Error>> {
    let mut manifest = sample();
    manifest["l10n"] = "./l10n".into();
    manifest["displayName"] = "%name%".into();
    let fixture = fixture(&manifest)?;
    fs::create_dir(fixture.root.join("l10n"))?;
    fs::write(fixture.root.join("package.nls.he.json"), "{}")?;
    fs::write(fixture.root.join("package.nls.he.txt"), "{}")?;
    fs::write(fixture.root.join("l10n/bundle.l10n.he.json"), "{}")?;
    assert!(fixture.install()?.is_manifest_changed);
    assert!(fixture.installed.join("package.nls.he.json").is_file());
    assert!(!fixture.installed.join("package.nls.he.txt").exists());
    assert!(fixture.installed.join("l10n/bundle.l10n.he.json").is_file());
    assert!(!fixture.install()?.is_manifest_changed);
    // A bundle is read live, so only a translation of the manifest's own texts waits for a reload
    fs::write(
        fixture.root.join("l10n/bundle.l10n.he.json"),
        r#"{ "a": "b" }"#,
    )?;
    assert!(!fixture.install()?.is_manifest_changed);
    assert_eq!(
        fs::read_to_string(fixture.installed.join("l10n/bundle.l10n.he.json"))?,
        r#"{ "a": "b" }"#
    );
    fs::write(
        fixture.root.join("package.nls.he.json"),
        r#"{ "name": "b" }"#,
    )?;
    assert!(fixture.install()?.is_manifest_changed);
    Ok(())
}

#[test]
fn a_percent_sign_of_the_manifests_own_text_names_no_translation(
) -> Result<(), Box<dyn std::error::Error>> {
    let mut manifest = sample();
    manifest["description"] = "100% hot".into();
    let fixture = fixture(&manifest)?;
    assert!(!fixture.install()?.is_manifest_changed);
    fs::write(fixture.root.join("package.nls.he.json"), "{}")?;
    assert!(!fixture.install()?.is_manifest_changed);
    Ok(())
}

#[test]
fn the_running_loader_takes_new_options_and_names_the_changed_modules(
) -> Result<(), Box<dyn std::error::Error>> {
    let fixture = fixture(&sample())?;
    let changes = |port| {
        let found = fixture.install_with(&loader(port)?)?;
        Ok::<_, Box<dyn std::error::Error>>((
            found.loader,
            found.is_bootstrap_changed(),
            found.changed_modules,
        ))
    };
    let edit = |name: &str| {
        fs::write(
            fixture.runtime().join(name),
            "// as an older install left it",
        )
    };
    changes(PORT)?;
    assert_eq!(
        changes(MOVED_PORT)?,
        (LoaderChange::Reconfigured, false, Vec::new())
    );
    edit("live/surfaces/views.cjs")?;
    let replaced = |name: &str| (LoaderChange::Replaced, false, vec![name.to_owned()]);
    assert_eq!(changes(MOVED_PORT)?, replaced("live/surfaces/views.cjs"));
    edit("loader.cjs")?;
    assert_eq!(
        changes(MOVED_PORT)?,
        (LoaderChange::Same, true, vec!["loader.cjs".to_owned()])
    );
    Ok(())
}

#[test]
fn removes_a_runtime_file_an_earlier_install_left() -> Result<(), Box<dyn std::error::Error>> {
    let fixture = fixture(&sample())?;
    let stale = fixture.runtime().join("stale.cjs");
    fs::create_dir_all(fixture.runtime())?;
    fs::write(&stale, "")?;
    fixture.install()?;
    assert!(!stale.exists());
    Ok(())
}

#[test]
fn finds_the_one_installed_version_and_reports_a_missing_extension(
) -> Result<(), Box<dyn std::error::Error>> {
    let fixture = fixture(&sample())?;
    let mut manifest = sample();
    manifest["version"] = "2.0.0".into();
    fixture.write_source(&manifest)?;
    assert_eq!(fixture.install()?.folder, fixture.installed);
    fs::remove_dir_all(&fixture.installed)?;
    let missing = fixture.install();
    assert!(missing
        .is_err_and(|error| matches!(error.downcast_ref(), Some(Error::NotInstalled { .. }))));
    Ok(())
}

#[test]
fn a_main_that_changes_format_leaves_the_installed_extension_as_it_was(
) -> Result<(), Box<dyn std::error::Error>> {
    let mut manifest = sample();
    let fixture = fixture(&manifest)?;
    fixture.install()?;
    // The task names the same loader entry for either format
    manifest["main"] = "./dist/extension.mjs".into();
    fixture.write_source(&manifest)?;
    let switched = fixture.install()?;
    assert_eq!(switched.loader, LoaderChange::Same);
    assert!(!switched.is_manifest_changed && !switched.is_contributions_changed);
    Ok(())
}
