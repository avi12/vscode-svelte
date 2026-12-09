//! Imports only Vite compiles. `web-hot` compiles `Svelte`, `TypeScript`, `JavaScript`, `CSS` and `JSON`,
//! answers any other import with the file's URL and bundles a `CommonJS` package without its named
//! exports, so `dev` serves pages with such an import through the extension's own Vite.

use std::fmt::{self, Display, Formatter};
use std::fs;
use std::path::{Path, PathBuf};

use rayon::prelude::*;
use vscode_sources::{MANIFEST_FILE, NODE_MODULES};

/// What `build` compiles and `web-hot` does not.
const VITE_SUFFIXES: [&str; 14] = [
    ".scss",
    ".sass",
    ".less",
    ".styl",
    ".stylus",
    ".pcss",
    ".postcss",
    ".sss",
    ".module.css",
    ".tsx",
    ".jsx",
    ".vue",
    ".astro",
    ".mdx",
];
/// The queries only Vite answers; `web-hot` has `?raw` and `?url`.
const VITE_QUERIES: [&str; 4] = ["inline", "worker", "sharedworker", "init"];
/// The fields of a package's manifest by which it has ES modules.
const MODULE_FIELDS: [&str; 3] = ["module", "exports", "svelte"];
const SCRIPT_EXTENSIONS: [&str; 5] = ["ts", "js", "mts", "mjs", "svelte"];
const STYLESHEET_EXTENSION: &str = "css";
/// Folders of what a build writes; those whose name starts with a dot are skipped too.
const BUILT_FOLDERS: [&str; 3] = [NODE_MODULES, "dist", "out"];
const QUOTES: [char; 2] = ['"', '\''];

/// An import only Vite compiles.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct ViteImport {
    file: PathBuf,
    specifier: String,
}

impl Display for ViteImport {
    fn fmt(&self, formatter: &mut Formatter<'_>) -> fmt::Result {
        write!(
            formatter,
            "{}: the pages are served by Vite for the import \"{}\"",
            self.file.display(),
            self.specifier
        )
    }
}

/// The quoted specifier `text` starts with, after any space and opening parenthesis.
fn quoted(text: &str) -> Option<&str> {
    let text = text.trim_start_matches(|next: char| next.is_whitespace() || next == '(');
    let inside = text.strip_prefix(QUOTES)?;
    inside.split_once(QUOTES).map(|(specifier, _)| specifier)
}

/// The specifiers a line of a script imports.
fn script_specifiers(line: &str) -> impl Iterator<Item = &str> {
    let line = line.trim_start();
    let is_comment = line.starts_with("//") || line.starts_with('*');
    let is_static = ["import", "export", "}"]
        .iter()
        .any(|start| line.starts_with(start));
    let side_effect = line.strip_prefix("import").and_then(quoted);
    let from = is_static
        .then(|| line.split_once(" from "))
        .flatten()
        .and_then(|(_, after)| quoted(after));
    let dynamic = line
        .match_indices("import(")
        .filter_map(|(position, found)| line.get(position + found.len()..).and_then(quoted));
    // `import(` at a line's start is a dynamic one, which the last finds
    let side_effect = side_effect.filter(|_| !line.starts_with("import("));
    side_effect
        .into_iter()
        .chain(from)
        .chain(dynamic)
        .filter(move |_| !is_comment)
}

/// Whether `specifier` names a file or asks a query only Vite compiles.
fn is_vite_file(specifier: &str) -> bool {
    match specifier.split_once('?') {
        Some((_, query)) => query.split('&').any(|part| VITE_QUERIES.contains(&part)),
        None => VITE_SUFFIXES
            .iter()
            .any(|suffix| specifier.ends_with(suffix)),
    }
}

/// Whether the package `specifier` names, installed above `file`, is `CommonJS` alone.
fn is_common_js(file: &Path, specifier: &str) -> bool {
    let is_bare = specifier.starts_with(|first: char| first.is_ascii_lowercase() || first == '@')
        && !specifier.contains(':');
    if !is_bare {
        return false;
    }
    let parts = if specifier.starts_with('@') { 2 } else { 1 };
    let name: Vec<&str> = specifier.split('/').take(parts).collect();
    let manifest = file.ancestors().skip(1).find_map(|folder| {
        let package = folder.join(NODE_MODULES).join(name.join("/"));
        fs::read(package.join(MANIFEST_FILE)).ok()
    });
    let Some(manifest) = manifest.and_then(|text| {
        serde_json::from_slice::<serde_json::Map<String, serde_json::Value>>(&text).ok()
    }) else {
        return false;
    };
    let is_typed_module = manifest.get("type").is_some_and(|kind| kind == "module");
    // A package of types alone has no `main` to bundle
    manifest.contains_key("main")
        && !is_typed_module
        && !MODULE_FIELDS
            .iter()
            .any(|field| manifest.contains_key(*field))
}

/// Whether a line of a script imports values by name.
fn is_named_import(line: &str) -> bool {
    let line = line.trim_start();
    let is_types = line.starts_with("import type ") || line.starts_with("export type ");
    let is_listed = line.starts_with('}')
        || line
            .split_once(" from ")
            .is_some_and(|(names, _)| names.contains('{'));
    is_listed && !is_types
}

fn vite_imports_in(file: &Path, source: &str) -> Vec<ViteImport> {
    let extension = file.extension().and_then(|found| found.to_str());
    let is_stylesheet = extension == Some(STYLESHEET_EXTENSION);
    let is_script = extension.is_some_and(|found| SCRIPT_EXTENSIONS.contains(&found));
    let specifiers: Vec<&str> = if is_stylesheet {
        let imports = source
            .lines()
            .filter_map(|line| line.trim_start().strip_prefix("@import"));
        imports
            .filter_map(quoted)
            .filter(|specifier| is_vite_file(specifier))
            .collect()
    } else if is_script {
        source
            .lines()
            .flat_map(|line| {
                let is_named = is_named_import(line);
                script_specifiers(line).filter(move |specifier| {
                    is_vite_file(specifier) || is_named && is_common_js(file, specifier)
                })
            })
            .collect()
    } else {
        Vec::new()
    };
    specifiers
        .into_iter()
        .map(|specifier| ViteImport {
            file: file.to_path_buf(),
            specifier: specifier.to_owned(),
        })
        .collect()
}

fn is_own_source(root: &Path, file: &Path) -> bool {
    let relative = file.strip_prefix(root).unwrap_or(file);
    let Some(folders) = relative.parent() else {
        return true;
    };
    !folders.components().any(|part| {
        let name = part.as_os_str().to_string_lossy();
        name.starts_with('.') && name != ".." || BUILT_FOLDERS.contains(&name.as_ref())
    })
}

/// The imports only Vite compiles, of those of `files` that are the extension's own sources.
pub(crate) fn vite_imports(root: &Path, files: &[PathBuf]) -> Vec<ViteImport> {
    files
        .par_iter()
        .filter(|file| is_own_source(root, file))
        .flat_map_iter(|file| {
            // A removed file imports nothing
            let source = fs::read_to_string(file).unwrap_or_default();
            vite_imports_in(file, &source)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::Path;

    use crate::check::imports::{vite_imports, vite_imports_in};

    fn specifiers(file: &str, source: &str) -> Vec<String> {
        let found = vite_imports_in(Path::new(file), source);
        found.into_iter().map(|one| one.specifier).collect()
    }

    #[test]
    fn names_what_the_server_would_turn_into_a_url() {
        let script =
            "import './a.scss';\nimport App from \"./App.tsx\";\n} from './b.module.css';\n\
                      const c = await import('./c.less');\nexport * from './d.vue';";
        assert_eq!(
            specifiers("main.ts", script),
            [
                "./a.scss",
                "./App.tsx",
                "./b.module.css",
                "./c.less",
                "./d.vue"
            ]
        );
        assert_eq!(specifiers("a.css", "@import './b.scss';"), ["./b.scss"]);
    }

    #[test]
    fn leaves_what_the_server_compiles_or_answers() {
        let script = "import './a.css';\nimport text from './a.scss?raw';\n// import './b.scss';\n\
                      const name = 'theme.scss';";
        assert_eq!(specifiers("main.ts", script), Vec::<String>::new());
        // A preprocessed style block resolves its own imports
        let component = "<style>
@import './a.scss';
</style>";
        assert_eq!(specifiers("App.svelte", component), Vec::<String>::new());
    }

    #[test]
    fn names_the_queries_only_vite_answers() {
        let script = "import a from './a.css?inline';
import W from './w.ts?worker&inline';";
        assert_eq!(
            specifiers("main.ts", script),
            ["./a.css?inline", "./w.ts?worker&inline"]
        );
    }

    #[test]
    fn names_a_named_import_of_a_common_js_package() -> std::io::Result<()> {
        let root = tempfile::tempdir()?;
        let install = |name: &str, manifest: &str| {
            let folder = root.path().join("node_modules").join(name);
            fs::create_dir_all(&folder)?;
            fs::write(folder.join("package.json"), manifest)
        };
        install("old", r#"{"main":"index.js"}"#)?;
        install("new", r#"{"main":"index.js","type":"module"}"#)?;
        let main = root.path().join("main.ts");
        let source = "import { a } from 'old';
import b from 'old';
import { c } from 'new';
                      import type { D } from 'old';
} from 'old/part';";
        let found = vite_imports_in(&main, source);
        let named: Vec<&str> = found.iter().map(|one| one.specifier.as_str()).collect();
        assert_eq!(named, ["old", "old/part"]);
        Ok(())
    }

    #[test]
    fn reads_the_own_sources_alone() -> std::io::Result<()> {
        let root = tempfile::tempdir()?;
        let files = ["main.ts", "out/main.js", ".cache/main.ts"].map(|name| root.path().join(name));
        for file in &files {
            fs::create_dir_all(file.parent().unwrap_or(root.path()))?;
            fs::write(file, "import './a.scss';")?;
        }
        let found = vite_imports(root.path(), &files);
        assert_eq!(found.len(), 1);
        Ok(())
    }
}
