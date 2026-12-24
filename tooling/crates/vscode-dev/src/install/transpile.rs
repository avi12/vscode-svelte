//! A runtime module written in `TypeScript`, as the `CommonJS` module the loader requires.
//!
//! The contract, which every module of the runtime that is a `.ts` file keeps:
//!
//! - it is an `ECMAScript` module whose types are erasable (no `enum`, no `namespace`, no
//!   parameter properties), as `erasableSyntaxOnly` makes the type checker insist
//! - a relative import names the `.ts` file; the output names the `.cjs` it is compiled to
//! - no top-level `await` and no `import.meta`: neither exists in a `CommonJS` module, and both
//!   are rejected with the line and column they are at
//! - a binding an import brings is a copy of what the module exported when it was required, not
//!   a live one

mod cjs;
mod diagnostic;
mod guard;
mod names;

use std::path::Path;

use oxc_allocator::Allocator;
use oxc_codegen::Codegen;
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_span::SourceType;
use oxc_transformer::{TransformOptions, Transformer, TypeScriptOptions};

use crate::install::files::replace_bytes_if_different;

pub(crate) use diagnostic::{Diagnostic, Failure, Failures};

/// `source`, which holds only types that can be erased, as plain JavaScript that is still a module.
fn strip_types(source: &str, file: &Path) -> Result<String, Failure> {
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, source, SourceType::ts().with_module(true)).parse();
    if parsed.diagnostics.has_errors() {
        let found = parsed
            .diagnostics
            .iter()
            .map(|one| Diagnostic::from_oxc(source, one))
            .collect();
        return Err(Failure::new(file, found));
    }
    let mut program = parsed.program;
    let found = guard::check(&program, source);
    if !found.is_empty() {
        return Err(Failure::new(file, found));
    }
    let scoping = SemanticBuilder::new()
        .build(&program)
        .semantic
        .into_scoping();
    // `verbatimModuleSyntax`, as the type checker has it: only what says `type` is dropped
    let options = TransformOptions {
        typescript: TypeScriptOptions {
            only_remove_type_imports: true,
            ..TypeScriptOptions::default()
        },
        ..TransformOptions::default()
    };
    let transformed =
        Transformer::new(&allocator, file, &options).build_with_scoping(scoping, &mut program);
    if transformed.diagnostics.has_errors() {
        let found = transformed
            .diagnostics
            .iter()
            .map(|one| Diagnostic::from_oxc(source, one))
            .collect();
        return Err(Failure::new(file, found));
    }
    // Nothing runs the compiled module as a program, and a hashbang is one only as the first line
    program.hashbang = None;
    Ok(Codegen::new().build(&program).code)
}

/// The `CommonJS` module that `source`, the text of the `TypeScript` module `file`, compiles to.
/// The same text always compiles to the same module.
pub(crate) fn transpile(source: &str, file: &Path) -> Result<String, Failure> {
    cjs::to_commonjs(&strip_types(source, file)?, file)
}

/// Writes at `to` the module that the `TypeScript` file `from` compiles to, unless it is there.
pub(crate) fn write_compiled(from: &Path, to: &Path) -> crate::support::error::Result<()> {
    let text = std::fs::read_to_string(from)
        .map_err(crate::support::error::Error::on("cannot read", from))?;
    let compiled = transpile(&text, from)
        .map_err(|found| crate::support::error::Error::Transpile(Failures(vec![found])))?;
    replace_bytes_if_different(compiled.as_bytes(), to)?;
    Ok(())
}

#[cfg(test)]
mod tests;
