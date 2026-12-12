//! What is enumerated from the declaration files on disk: the members of `vscode`, the globals of
//! TypeScript's web libraries and the namespaces of `@types/chrome`.

use oxc_allocator::Allocator;
use oxc_ast::ast::{Declaration, Program, PropertyKey, Statement, TSSignature};
use oxc_parser::Parser;
use oxc_span::{GetSpan, SourceType, Span};

use crate::error::{Error, Result};

pub(crate) mod chrome;
pub(crate) mod vscode;
pub(crate) mod web;

/// Parses a declaration file; `name` says which one an error was in.
pub(crate) fn parse<'source>(
    allocator: &'source Allocator,
    name: &str,
    source: &'source str,
) -> Result<Program<'source>> {
    let parsed = Parser::new(allocator, source, SourceType::d_ts()).parse();
    match parsed.diagnostics.first() {
        Some(first) => Err(Error::Syntax {
            name: name.to_owned(),
            reason: first.to_string(),
        }),
        None => Ok(parsed.program),
    }
}

/// The declaration a statement makes, with or without `export`.
pub(crate) fn declaration_of<'tree, 'source>(
    statement: &'tree Statement<'source>,
) -> Option<&'tree Declaration<'source>> {
    match statement {
        Statement::ExportDeclaration(export) => Some(&export.declaration),
        other => other.as_declaration(),
    }
}

/// The names a variable, function, class or enum declaration declares; the text of each.
pub(crate) fn declared_names<'source>(
    declaration: &Declaration<'_>,
    source: &'source str,
) -> Vec<&'source str> {
    match declaration {
        Declaration::VariableDeclaration(variable) => variable
            .declarations
            .iter()
            .map(|declarator| declarator.id.span().source_text(source))
            .collect(),
        Declaration::FunctionDeclaration(function) => function
            .id
            .iter()
            .map(|ident| ident.span.source_text(source))
            .collect(),
        Declaration::ClassDeclaration(class) => class
            .id
            .iter()
            .map(|ident| ident.span.source_text(source))
            .collect(),
        Declaration::TSEnumDeclaration(item) => vec![item.id.span.source_text(source)],
        _ => Vec::new(),
    }
}

/// The name of a member of an interface, as written; a computed one keeps its brackets. A call,
/// construct or index signature has none.
pub(crate) fn signature_name(signature: &TSSignature<'_>, source: &str) -> Option<String> {
    let (key, member): (&PropertyKey<'_>, Span) = match signature {
        TSSignature::TSPropertySignature(property) => (&property.key, property.span),
        TSSignature::TSMethodSignature(method) => (&method.key, method.span),
        _ => return None,
    };
    let key_span = key.span();
    // The tree does not say a key is computed, but the text before it does
    let before = Span::new(member.start, key_span.start).source_text(source);
    let name = key_span.source_text(source);
    Some(if before.trim_end().ends_with('[') {
        format!("[{name}]")
    } else {
        name.to_owned()
    })
}
