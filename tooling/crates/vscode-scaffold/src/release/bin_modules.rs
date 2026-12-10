//! Writes the `.mjs` files the published command line starts from, whose types Node will not strip
//! under `node_modules`. They are build output, which cleaning removes.

use std::path::{Path, PathBuf};

use oxc_allocator::Allocator;
use oxc_codegen::Codegen;
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_span::SourceType;
use oxc_transformer::{TransformOptions, Transformer, TypeScriptOptions};

use crate::{read, write, Error, Result};

const SOURCE_FOLDER: &str = "src";
const MODULES: [&str; 3] = ["launch", "register-typescript", "typescript-hook"];

/// How a module is spelled: as written, and as published.
#[derive(Debug, Clone, Copy)]
enum Spelling {
    TypeScript,
    Module,
}

fn module(folder: &Path, name: &str, spelling: Spelling) -> PathBuf {
    let extension = match spelling {
        Spelling::TypeScript => "ts",
        Spelling::Module => "mjs",
    };
    folder
        .join(SOURCE_FOLDER)
        .join(format!("{name}.{extension}"))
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
    for name in MODULES {
        let file = module(folder, name, Spelling::TypeScript);
        let code = strip_types(&file, &read(&file)?)?;
        write(&module(folder, name, Spelling::Module), code)?;
    }
    Ok(())
}

pub(crate) fn remove_all(folder: &Path) -> Result<()> {
    for name in MODULES {
        let file = module(folder, name, Spelling::Module);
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

    use crate::release::bin_modules::strip_types;

    #[test]
    fn keeps_the_code_and_drops_the_types() {
        let source = "#!/usr/bin/env node\nimport type { A } from \"a\";\nimport { b } from \"b\";\nexport function f(x: A): void { b(x as string); }\n";
        let code = strip_types(Path::new("a.ts"), source).unwrap();
        assert!(code.starts_with("#!/usr/bin/env node\n"));
        assert!(code.contains("from \"b\""));
        assert!(!code.contains("from \"a\""));
        assert!(!code.contains(": A"));
    }
}
