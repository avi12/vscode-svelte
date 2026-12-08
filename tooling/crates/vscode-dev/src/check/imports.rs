//! Imports the pages' server cannot compile. `web-hot` compiles Svelte, TypeScript, JavaScript,
//! CSS and JSON, and answers any other import with the file's URL, so `dev` names these itself.

use std::fmt::{self, Display, Formatter};
use std::fs;
use std::path::{Path, PathBuf};

use rayon::prelude::*;
use vscode_sources::NODE_MODULES;

/// What `build` compiles and the pages' server does not.
const REFUSED_SUFFIXES: [&str; 14] = [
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
const SCRIPT_EXTENSIONS: [&str; 5] = ["ts", "js", "mts", "mjs", "svelte"];
const STYLESHEET_EXTENSION: &str = "css";
/// Folders of what a build writes; those whose name starts with a dot are skipped too.
const BUILT_FOLDERS: [&str; 3] = [NODE_MODULES, "dist", "out"];
const QUOTES: [char; 2] = ['"', '\''];

/// An import that would run as the file's URL.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Refused {
    file: PathBuf,
    specifier: String,
}

impl Display for Refused {
    fn fmt(&self, formatter: &mut Formatter<'_>) -> fmt::Result {
        write!(
            formatter,
            "{}: dev cannot compile the import \"{}\" (pages take Svelte, TypeScript, JavaScript, \
             plain CSS and JSON), so it would be only the file's URL; `build` compiles it",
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

/// Whether the server would answer `specifier` with a URL where `build` compiles the file.
fn is_refused(specifier: &str) -> bool {
    // `?raw` and `?url` ask for the text and the URL, which the server answers
    !specifier.contains('?')
        && REFUSED_SUFFIXES
            .iter()
            .any(|suffix| specifier.ends_with(suffix))
}

fn refused_in(file: &Path, source: &str) -> Vec<Refused> {
    let extension = file.extension().and_then(|found| found.to_str());
    let is_stylesheet = extension == Some(STYLESHEET_EXTENSION);
    let is_script = extension.is_some_and(|found| SCRIPT_EXTENSIONS.contains(&found));
    let specifiers: Vec<&str> = if is_stylesheet {
        let imports = source
            .lines()
            .filter_map(|line| line.trim_start().strip_prefix("@import"));
        imports.filter_map(quoted).collect()
    } else if is_script {
        source.lines().flat_map(script_specifiers).collect()
    } else {
        Vec::new()
    };
    specifiers
        .into_iter()
        .filter(|specifier| is_refused(specifier))
        .map(|specifier| Refused {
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

/// The refused imports of those of `files` that are the extension's own sources.
pub(crate) fn refused(root: &Path, files: &[PathBuf]) -> Vec<Refused> {
    files
        .par_iter()
        .filter(|file| is_own_source(root, file))
        .flat_map_iter(|file| {
            // A removed file imports nothing
            let source = fs::read_to_string(file).unwrap_or_default();
            refused_in(file, &source)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::Path;

    use crate::check::imports::{refused, refused_in};

    fn specifiers(file: &str, source: &str) -> Vec<String> {
        let found = refused_in(Path::new(file), source);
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
    fn reads_the_own_sources_alone() -> std::io::Result<()> {
        let root = tempfile::tempdir()?;
        let files = ["main.ts", "out/main.js", ".cache/main.ts"].map(|name| root.path().join(name));
        for file in &files {
            fs::create_dir_all(file.parent().unwrap_or(root.path()))?;
            fs::write(file, "import './a.scss';")?;
        }
        let found = refused(root.path(), &files);
        assert_eq!(found.len(), 1);
        Ok(())
    }
}
