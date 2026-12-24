//! `create <name>`: a new extension from the minimal template, which is a manifest, a command, a
//! webview view with a Svelte page, the TypeScript and Vite configs and `vscode-svelte.config.ts`.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use crate::{words, write, Error, Result};

const VERSION_FLAG: &str = "--version";

macro_rules! template {
    ($output:literal, $source:literal) => {
        ($output, include_str!(concat!("../template/", $source)))
    };
}

/// Each file of a new extension with its template. A name npm would strip the dot from is spelled
/// without it in the template.
const TEMPLATES: [(&str, &str); 11] = [
    template!(".gitignore", "gitignore.tpl"),
    template!(".vscodeignore", ".vscodeignore.tpl"),
    template!("README.md", "README.md.tpl"),
    template!("package.json", "package.json.tpl"),
    template!("tsconfig.json", "tsconfig.json.tpl"),
    template!("vite.config.ts", "vite.config.ts.tpl"),
    template!("vscode-svelte.config.ts", "vscode-svelte.config.ts.tpl"),
    template!("entrypoints/tsconfig.json", "entrypoints/tsconfig.json.tpl"),
    template!(
        "entrypoints/main/App.svelte",
        "entrypoints/main/App.svelte.tpl"
    ),
    template!("entrypoints/main/index.ts", "entrypoints/main/index.ts.tpl"),
    template!("entrypoints/main/main.ts", "entrypoints/main/main.ts.tpl"),
];

pub(crate) fn command(folder: &Path, arguments: &[OsString]) -> Result<ExitCode> {
    let [name, VERSION_FLAG, version] = words(arguments)?[..] else {
        return Err(Error::Usage);
    };
    let root = create(folder, name, version)?;
    println!(
        "Created {}\nNext: cd {name}, bun install, bun run dev",
        root.display()
    );
    Ok(ExitCode::SUCCESS)
}

/// Whether `name` is lowercase words of letters and digits joined by hyphens, a letter first.
fn is_name(name: &str) -> bool {
    name.starts_with(|first: char| first.is_ascii_lowercase())
        && name.split('-').all(|word| {
            !word.is_empty()
                && word
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
        })
}

fn capitalized(word: &str) -> String {
    let mut characters = word.chars();
    characters
        .next()
        .map(|first| first.to_ascii_uppercase())
        .into_iter()
        .chain(characters)
        .collect()
}

/// What each placeholder of the templates stands for.
fn replacements(name: &str, version: &str) -> [(&'static str, String); 4] {
    let mut parts = name.split('-');
    let first = parts.next().unwrap_or(name).to_owned();
    let id = first + &parts.map(capitalized).collect::<String>();
    let title: Vec<String> = name.split('-').map(capitalized).collect();
    [
        ("__NAME__", name.to_owned()),
        ("__ID__", id),
        ("__TITLE__", title.join(" ")),
        ("__VERSION__", format!("^{version}")),
    ]
}

/// Makes the extension folder `name` in `parent`, depending on `version` of vscode-svelte.
fn create(parent: &Path, name: &str, version: &str) -> Result<PathBuf> {
    if !is_name(name) {
        return Err(Error::Invalid(format!(
            "\"{name}\" is not a name: use lowercase letters and digits, with hyphens between words"
        )));
    }
    let root = parent.join(name);
    // Made in one step, so of two runs for one name only one writes into it
    std::fs::create_dir(&root).map_err(|error| {
        let is_taken = error.kind() == std::io::ErrorKind::AlreadyExists;
        if is_taken {
            Error::Invalid(format!("{} already exists", root.display()))
        } else {
            Error::file("cannot make", &root)(error)
        }
    })?;
    let values = replacements(name, version);
    for (output, template) in TEMPLATES {
        let text = values
            .iter()
            .fold(template.to_owned(), |text, (placeholder, value)| {
                text.replace(placeholder, value)
            });
        let target = output
            .split('/')
            .fold(root.clone(), |path, part| path.join(part));
        if let Some(holder) = target.parent() {
            std::fs::create_dir_all(holder).map_err(Error::file("cannot make", holder))?;
        }
        write(&target, text)?;
    }
    Ok(root)
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use serde_json::Value;

    use crate::create::{create, TEMPLATES};

    fn json(file: &Path) -> Value {
        serde_json::from_str(&std::fs::read_to_string(file).unwrap()).unwrap()
    }

    #[test]
    fn scaffolds_the_minimal_extension_with_its_names_filled_in() {
        let parent = tempfile::tempdir().unwrap();
        let root = create(parent.path(), "my-first-ext", "1.2.3").unwrap();
        let text = std::fs::read_to_string(root.join("package.json")).unwrap();
        let manifest: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(manifest.get("name").unwrap(), "my-first-ext");
        assert!(text.contains("\"myFirstExt.hello\""));
        assert!(text.contains("\"vscode-svelte\": \"^1.2.3\""));
        for (output, _) in TEMPLATES {
            let written = std::fs::read_to_string(root.join(output)).unwrap();
            assert!(!written.contains("__NAME__") && !written.contains("__ID__"));
        }
    }

    /// CI type-checks and builds the examples, so what they are made with is what a new extension is.
    #[test]
    fn a_new_extension_is_made_with_what_the_examples_are() {
        let parent = tempfile::tempdir().unwrap();
        let made = create(parent.path(), "same-tools", "1.0.0").unwrap();
        let example = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../examples/counter-view");
        let both = |file: &str, pointer: &str| {
            [&made, &example].map(|root| json(&root.join(file)).pointer(pointer).unwrap().clone())
        };
        let [mut packages, mut packages_of_example] = both("package.json", "/devDependencies");
        for found in [&mut packages, &mut packages_of_example] {
            // The example takes it from this repository
            found.as_object_mut().unwrap().remove("vscode-svelte");
        }
        assert_eq!(packages, packages_of_example);
        for (file, pointer) in [
            ("package.json", "/scripts/check"),
            ("package.json", "/engines"),
            ("tsconfig.json", "/compilerOptions/types"),
            ("entrypoints/tsconfig.json", "/compilerOptions/types"),
        ] {
            let [new, old] = both(file, pointer);
            assert_eq!(new, old, "{file} {pointer}");
        }
    }

    #[test]
    fn refuses_a_bad_name_and_an_existing_folder() {
        let parent = tempfile::tempdir().unwrap();
        for name in ["Bad Name", "1st", "-a", "a-", "a--b", "", "../up", "a_b"] {
            let error = create(parent.path(), name, "1.0.0").unwrap_err();
            assert!(error.to_string().contains("not a name"), "{name}");
        }
        create(parent.path(), "twice-2", "1.0.0").unwrap();
        let error = create(parent.path(), "twice-2", "1.0.0").unwrap_err();
        assert!(error.to_string().contains("already exists"));
    }
}
