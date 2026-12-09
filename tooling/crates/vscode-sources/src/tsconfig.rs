//! An extension's tsconfig with every file it extends: the files whose change shapes how imports
//! resolve, and the folders outside the extension that its `paths` lead to.

use std::collections::{BTreeMap, VecDeque};
use std::path::{Path, PathBuf};

use hot_core::canonical;
use serde::Deserialize;

use crate::{candidates, is_installed, jsonc, normalize, OneOrMany, MANIFEST_FILE};

const TSCONFIG: &str = "tsconfig.json";
/// What an `extends` may leave out of the file it names.
const JSON_SUFFIX: &str = ".json";

/// What an extension's tsconfig chain names.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Chain {
    /// The files, nearest first.
    pub files: Vec<PathBuf>,
    /// The folders its `paths` lead to outside the extension, other than installed ones. A folder
    /// that holds the extension is kept: the server skips dependencies in every folder it watches.
    pub outside_folders: Vec<PathBuf>,
}

/// What is read of a tsconfig.
#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct TsConfig {
    extends: OneOrMany<String>,
    compiler_options: CompilerOptions,
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct CompilerOptions {
    base_url: Option<PathBuf>,
    paths: Option<BTreeMap<String, Vec<String>>>,
}

/// What is read of a package's manifest.
#[derive(Default, Deserialize)]
struct PackageManifest {
    tsconfig: Option<PathBuf>,
}

/// The file a package's manifest names in `tsconfig`, when it exists.
fn tsconfig_field(folder: &Path) -> Option<PathBuf> {
    let PackageManifest { tsconfig } = jsonc::read(&folder.join(MANIFEST_FILE));
    let named = tsconfig?;
    Some(normalize(&folder.join(named))).filter(|file| file.is_file())
}

/// The tsconfig at `candidate`: its `tsconfig` field, or a file of that name, or with `.json`,
/// or its `tsconfig.json`.
fn probe(candidate: &Path) -> Option<PathBuf> {
    let named = candidate
        .is_dir()
        .then(|| tsconfig_field(candidate))
        .flatten();
    if named.is_some() {
        return named;
    }
    let mut with_extension = candidate.as_os_str().to_owned();
    with_extension.push(JSON_SUFFIX);
    let in_folder = candidate.join(TSCONFIG);
    let with_extension = Path::new(&with_extension);
    let found = [candidate, with_extension, &in_folder]
        .into_iter()
        .find(|file| file.is_file());
    found.map(Path::to_path_buf)
}

/// The tsconfig a package names, looked for as Node does, and as the real file, so a linked
/// package is the source it is.
fn package_file(folder: &Path, name: &str) -> Option<PathBuf> {
    candidates(folder, name).find_map(|candidate| canonical(&probe(&candidate)?).ok())
}

/// The file an `extends` of `from` names: by a path, or by a package.
fn extended_file(from: &Path, name: &str) -> Option<PathBuf> {
    let folder = from.parent()?;
    let is_path = name.starts_with('.') || Path::new(name).is_absolute();
    if !is_path {
        return package_file(folder, name);
    }
    let file = normalize(&folder.join(name));
    if file.is_file() {
        return Some(file);
    }
    let mut with_extension = file.into_os_string();
    with_extension.push(JSON_SUFFIX);
    Some(PathBuf::from(with_extension))
}

/// The folder a `paths` target leads into: `../lib/*` into `../lib`, `../lib/one.ts` into the
/// file's folder.
fn folder_of(base: &Path, target: &str) -> Option<PathBuf> {
    let fixed = target.split('*').next().unwrap_or_default();
    let named = normalize(&base.join(fixed));
    let is_whole = if target.contains('*') {
        fixed.is_empty() || fixed.ends_with(['/', '\\'])
    } else {
        named.is_dir()
    };
    if is_whole {
        return Some(named);
    }
    named.parent().map(Path::to_path_buf)
}

/// The folder the `paths` targets of `file` are relative to, and the targets.
fn paths_of(file: &Path, options: CompilerOptions) -> Option<(PathBuf, Vec<String>)> {
    let written = options.paths?;
    let base_url = options.base_url.unwrap_or_else(|| PathBuf::from("."));
    let base = normalize(&file.parent()?.join(base_url));
    Some((base, written.into_values().flatten().collect()))
}

/// The chain of the extension in `root`.
pub fn chain(root: &Path) -> Chain {
    let mut files = Vec::new();
    let mut paths = None;
    let mut pending = VecDeque::from([root.join(TSCONFIG)]);
    // Nearest first, so the first `paths` found is the one in effect
    while let Some(file) = pending.pop_front() {
        let is_skipped = files.contains(&file) || !file.exists();
        if is_skipped {
            continue;
        }
        let config: TsConfig = jsonc::read(&file);
        // Of several, the last one wins, so it is looked at first
        let parents = config.extends.as_slice().iter().rev();
        pending.extend(parents.filter_map(|name| extended_file(&file, name)));
        if paths.is_none() {
            paths = paths_of(&file, config.compiler_options);
        }
        files.push(file);
    }
    let (base, targets) = paths.unwrap_or_default();
    let mut outside_folders: Vec<PathBuf> = Vec::new();
    for folder in targets.iter().filter_map(|target| folder_of(&base, target)) {
        let is_outside = folder.is_dir() && !is_installed(&folder) && !folder.starts_with(root);
        let is_new_outside = is_outside && !outside_folders.contains(&folder);
        if is_new_outside {
            outside_folders.push(folder);
        }
    }
    Chain {
        files,
        outside_folders,
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::io;
    use std::path::Path;

    use hot_core::canonical;

    use crate::tsconfig::chain;

    fn write(file: &Path, text: &str) -> io::Result<()> {
        if let Some(parent) = file.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(file, text)
    }

    #[test]
    fn follows_extends_and_names_the_aliased_folders_outside(
    ) -> Result<(), Box<dyn std::error::Error>> {
        let base = tempfile::tempdir()?;
        let workspace = canonical(base.path())?;
        let root = workspace.join("extension");
        fs::create_dir_all(workspace.join("lib"))?;
        write(
            &workspace.join("base.json"),
            r#"{ /* shared */ "compilerOptions": { "paths": { "@lib/*": ["./lib/*"], "@/*": ["./extension/*"], }, } }"#,
        )?;
        write(
            &root.join("tsconfig.json"),
            "{ \"extends\": \"../base\", // base\n}",
        )?;
        let found = chain(&root);
        assert_eq!(
            found.files,
            [root.join("tsconfig.json"), workspace.join("base.json")]
        );
        assert_eq!(found.outside_folders, [workspace.join("lib")]);
        write(
            &root.join("tsconfig.json"),
            r#"{ "compilerOptions": { "paths": { "@/*": ["../*"] } } }"#,
        )?;
        assert_eq!(chain(&root).outside_folders, [workspace]);
        Ok(())
    }

    #[test]
    fn follows_an_extends_that_names_a_package() -> Result<(), Box<dyn std::error::Error>> {
        let base = tempfile::tempdir()?;
        let workspace = canonical(base.path())?;
        let packages = workspace.join("node_modules");
        let files = [
            "@kit/base/strict.json",
            "plain/tsconfig.json",
            "named/config/main.json",
            "@kit/base/tsconfig.json",
        ];
        for file in files {
            write(&packages.join(file), "{}")?;
        }
        write(
            &packages.join("named/package.json"),
            r#"{ "tsconfig": "./config/main.json" }"#,
        )?;
        let root = workspace.join("extension");
        write(
            &root.join("tsconfig.json"),
            r#"{ "extends": ["@kit/base/strict", "plain", "named", "@kit/base"] }"#,
        )?;
        let mut found = chain(&root).files.split_off(1);
        found.sort();
        let mut expected = files
            .map(|file| canonical(&packages.join(file)))
            .into_iter()
            .collect::<Result<Vec<_>, _>>()?;
        expected.sort();
        assert_eq!(found, expected);
        Ok(())
    }
}
