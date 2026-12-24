//! Writes the `.mjs` files that Node loads from the published package by itself: those the command line
//! starts from, and the export of a Vite config that `svelte-check` or an editor reads. Node strips no
//! types under `node_modules`. They are build output, which cleaning removes.

use std::path::Path;

use oxc_allocator::Allocator;
use oxc_codegen::Codegen;
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_span::SourceType;
use oxc_transformer::{TransformOptions, Transformer, TypeScriptOptions};
use serde_json::{json, Value};

use crate::{pretty_json, read, write, Error, Result};

/// One of them, by its paths from the package's folder.
#[derive(Debug, Clone, Copy)]
struct BinModule {
    /// Imports nothing of the package but one of these from its own folder: Node would load the rest itself too.
    source: &'static str,
    published: &'static str,
}

const MODULES: [BinModule; 5] = [
    BinModule {
        source: "./src/launch.ts",
        published: "./src/launch.mjs",
    },
    BinModule {
        source: "./src/register-typescript.ts",
        published: "./src/register-typescript.mjs",
    },
    BinModule {
        source: "./src/typescript-hook.ts",
        published: "./src/typescript-hook.mjs",
    },
    BinModule {
        source: "./src/shared/vite/latest-syntax.ts",
        published: "./src/latest-syntax.mjs",
    },
    BinModule {
        source: "./src/shared/vite/svelte-syntax.ts",
        published: "./src/svelte-syntax.mjs",
    },
];
/// The conditions of an export: what TypeScript reads, and what Node loads.
const TYPES: &str = "types";
const DEFAULT: &str = "default";

/// What an export of such a module names.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Spelling {
    /// Its source, as in a checkout.
    TypeScript,
    /// The file written from it, as in the published package.
    Module,
}

/// The specifier of a module for one beside it.
fn neighbour(path: &str) -> String {
    let name = path.rsplit_once('/').map_or(path, |(_folder, name)| name);
    format!("\"./{name}\"")
}

/// The code with each import of another of these modules naming the file written from it.
fn with_published_imports(code: String) -> String {
    MODULES.iter().fold(code, |code, module| {
        code.replace(&neighbour(module.source), &neighbour(module.published))
    })
}

impl BinModule {
    fn is_named_by(self, target: &Value) -> bool {
        target.get(TYPES).unwrap_or(target) == self.source
    }

    fn target(self, spelling: Spelling) -> Value {
        match spelling {
            Spelling::TypeScript => self.source.into(),
            Spelling::Module => json!({ TYPES: self.source, DEFAULT: self.published }),
        }
    }
}

/// The module without its types; every import stays as written.
fn strip_types(file: &Path, source: &str) -> Result<String> {
    let unreadable = |reason: String| Error::Invalid(format!("{}: {reason}", file.display()));
    let allocator = Allocator::default();
    let mut parsed = Parser::new(&allocator, source, SourceType::ts().with_module(true)).parse();
    if let Some(error) = parsed.diagnostics.first() {
        return Err(unreadable(error.to_string()));
    }
    let scoping = SemanticBuilder::new()
        .build(&parsed.program)
        .semantic
        .into_scoping();
    let options = TransformOptions {
        typescript: TypeScriptOptions {
            only_remove_type_imports: true,
            ..TypeScriptOptions::default()
        },
        ..TransformOptions::default()
    };
    let transformed = Transformer::new(&allocator, file, &options)
        .build_with_scoping(scoping, &mut parsed.program);
    if let Some(error) = transformed.diagnostics.first() {
        return Err(unreadable(error.to_string()));
    }
    Ok(Codegen::new().build(&parsed.program).code)
}

pub(crate) fn write_all(folder: &Path) -> Result<()> {
    for module in MODULES {
        let file = folder.join(module.source);
        let code = strip_types(&file, &read(&file)?)?;
        write(&folder.join(module.published), with_published_imports(code))?;
    }
    Ok(())
}

/// Has the manifest's exports of these modules name their sources or the written files.
pub(crate) fn point_exports(manifest: &Path, spelling: Spelling) -> Result<()> {
    let mut content: Value = serde_json::from_str(&read(manifest)?)
        .map_err(|error| Error::Invalid(format!("{}: {error}", manifest.display())))?;
    let targets = content
        .get_mut("exports")
        .and_then(Value::as_object_mut)
        .into_iter()
        .flat_map(|exports| exports.values_mut());
    for target in targets {
        if let Some(module) = MODULES.iter().find(|module| module.is_named_by(target)) {
            *target = module.target(spelling);
        }
    }
    write(manifest, pretty_json(&content)?)
}

pub(crate) fn remove_all(folder: &Path) -> Result<()> {
    for module in MODULES {
        let file = folder.join(module.published);
        match std::fs::remove_file(&file) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
                return Err(Error::file("cannot remove", &file)(error));
            }
            _ => {}
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use crate::release::bin_modules::{
        point_exports, strip_types, with_published_imports, Spelling,
    };

    #[test]
    fn keeps_the_code_and_drops_the_types() {
        let source = "#!/usr/bin/env node\nimport type { A } from \"a\";\nimport { b } from \"b\";\nexport function f(x: A): void { b(x as string); }\n";
        let code = strip_types(Path::new("a.ts"), source).unwrap();
        assert!(code.starts_with("#!/usr/bin/env node\n"));
        assert!(code.contains("from \"b\""));
        assert!(!code.contains("from \"a\""));
        assert!(!code.contains(": A"));
    }

    #[test]
    fn an_import_of_another_module_names_its_written_file() {
        let code = "import { a } from \"./svelte-syntax.ts\";\nawait import(\"./cli.ts\");\n";
        assert_eq!(
            with_published_imports(code.to_owned()),
            "import { a } from \"./svelte-syntax.mjs\";\nawait import(\"./cli.ts\");\n"
        );
    }

    #[test]
    fn an_export_names_the_written_file_once_published_and_its_source_again() {
        let source = "{\n  \"exports\": {\n    \"./a\": \"./src/a.ts\",\n    \"./b\": \"./src/shared/vite/latest-syntax.ts\"\n  }\n}\n";
        let folder = tempfile::tempdir().unwrap();
        let manifest = folder.path().join("package.json");
        std::fs::write(&manifest, source).unwrap();
        point_exports(&manifest, Spelling::Module).unwrap();
        let published: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&manifest).unwrap()).unwrap();
        assert_eq!(published["exports"]["./a"], "./src/a.ts");
        assert_eq!(
            published["exports"]["./b"],
            serde_json::json!({
                "types": "./src/shared/vite/latest-syntax.ts",
                "default": "./src/latest-syntax.mjs"
            })
        );
        point_exports(&manifest, Spelling::TypeScript).unwrap();
        assert_eq!(std::fs::read_to_string(&manifest).unwrap(), source);
    }
}
