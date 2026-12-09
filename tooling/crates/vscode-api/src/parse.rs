//! Reads the members of the `vscode` module out of a declaration file.

use oxc_allocator::Allocator;
use oxc_ast::ast::{
    BindingPattern, Declaration, Statement, TSModuleBlock, TSNamespaceDeclaration,
    TSNamespaceDeclarationBody, TSType, TSTypeName, VariableDeclaration,
};
use oxc_parser::Parser;
use oxc_span::SourceType;

use crate::error::{Error, Result};
use crate::model::{Declared, Kind};

const MODULE_NAME: &str = "vscode";
const EVENT_TYPE: &str = "Event";

/// The declaration a statement makes, with or without `export`.
fn declaration_of<'a, 'b>(statement: &'b Statement<'a>) -> Option<&'b Declaration<'a>> {
    match statement {
        Statement::ExportDeclaration(export) => Some(&export.declaration),
        other => other.as_declaration(),
    }
}

fn is_event(type_annotation: Option<&TSType<'_>>) -> bool {
    let Some(TSType::TSTypeReference(reference)) = type_annotation else {
        return false;
    };
    matches!(&reference.type_name, TSTypeName::IdentifierReference(ident) if ident.name == EVENT_TYPE)
}

fn variables(namespace: &str, variable: &VariableDeclaration<'_>, into: &mut Vec<Declared>) {
    for declarator in &variable.declarations {
        let BindingPattern::BindingIdentifier(ident) = &declarator.id else {
            continue;
        };
        let annotation = declarator
            .type_annotation
            .as_ref()
            .map(|node| &node.type_annotation);
        into.push(Declared {
            namespace: namespace.to_owned(),
            name: ident.name.to_string(),
            kind: if is_event(annotation) {
                Kind::Event
            } else {
                Kind::Value
            },
        });
    }
}

fn namespace_members(
    namespace: &str,
    statements: &[Statement<'_>],
    into: &mut Vec<Declared>,
) -> Result<()> {
    for statement in statements {
        match declaration_of(statement) {
            Some(Declaration::FunctionDeclaration(function)) => {
                if let Some(ident) = &function.id {
                    into.push(Declared {
                        namespace: namespace.to_owned(),
                        name: ident.name.to_string(),
                        kind: Kind::Function,
                    });
                }
            }
            Some(Declaration::VariableDeclaration(variable)) => {
                variables(namespace, variable, into);
            }
            Some(Declaration::TSNamespaceDeclaration(nested)) => {
                return Err(Error::NestedNamespace(format!(
                    "{namespace}.{}",
                    nested.id.name
                )));
            }
            _ => {}
        }
    }
    Ok(())
}

fn top_level(declaration: &Declaration<'_>) -> Option<(String, Kind)> {
    match declaration {
        Declaration::ClassDeclaration(class) => {
            Some((class.id.as_ref()?.name.to_string(), Kind::Class))
        }
        Declaration::TSEnumDeclaration(item) => Some((item.id.name.to_string(), Kind::Enum)),
        Declaration::TSInterfaceDeclaration(item) => {
            Some((item.id.name.to_string(), Kind::Interface))
        }
        Declaration::TSTypeAliasDeclaration(item) => Some((item.id.name.to_string(), Kind::Type)),
        _ => None,
    }
}

fn namespace_block<'a, 'b>(
    namespace: &'b TSNamespaceDeclaration<'a>,
) -> Option<&'b TSModuleBlock<'a>> {
    match &namespace.body {
        TSNamespaceDeclarationBody::TSModuleBlock(block) => Some(block),
        TSNamespaceDeclarationBody::TSNamespaceDeclaration(_) => None,
    }
}

/// The namespace members and top-level types the `declare module 'vscode'` blocks of `source`
/// declare, in source order. `name` says which file it was in an error.
pub(crate) fn declarations(name: &str, source: &str) -> Result<Vec<Declared>> {
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, source, SourceType::d_ts()).parse();
    if let Some(first) = parsed.diagnostics.iter().next() {
        return Err(Error::Syntax {
            name: name.to_owned(),
            reason: first.to_string(),
        });
    }
    let mut declared = Vec::new();
    for statement in &parsed.program.body {
        let Some(Declaration::TSExternalModuleDeclaration(root)) = declaration_of(statement) else {
            continue;
        };
        let is_vscode = root.id.value == MODULE_NAME;
        if !is_vscode {
            continue;
        }
        let inner_statements = root.body.as_ref().map_or(&[][..], |block| &block.body[..]);
        for inner in inner_statements {
            match declaration_of(inner) {
                Some(Declaration::TSNamespaceDeclaration(namespace)) => {
                    let members =
                        namespace_block(namespace).map_or(&[][..], |block| &block.body[..]);
                    namespace_members(namespace.id.name.as_str(), members, &mut declared)?;
                }
                Some(other) => {
                    if let Some((item, kind)) = top_level(other) {
                        declared.push(Declared {
                            namespace: String::new(),
                            name: item,
                            kind,
                        });
                    }
                }
                None => {}
            }
        }
    }
    Ok(declared)
}

#[cfg(test)]
mod tests {
    use crate::error::Error;
    use crate::model::Kind;
    use crate::parse::declarations;

    const FIXTURE: &str = "declare module 'vscode' {
        export class Thing {}
        export enum Mode { A }
        export interface Shape {}
        export type Alias = string;
        export interface Event<T> {}
        export namespace demo {
            export function run(): void;
            export function run(value: string): void;
            export const onDidRun: Event<void>;
            export let current: string | undefined;
        }
    }";

    #[test]
    fn reads_every_kind_of_member() {
        let found: Vec<String> = declarations("fixture", FIXTURE)
            .unwrap()
            .iter()
            .map(|item| format!("{}.{}:{:?}", item.namespace, item.name, item.kind))
            .collect();
        assert_eq!(
            found,
            [
                ".Thing:Class",
                ".Mode:Enum",
                ".Shape:Interface",
                ".Alias:Type",
                ".Event:Interface",
                "demo.run:Function",
                "demo.run:Function",
                "demo.onDidRun:Event",
                "demo.current:Value"
            ]
        );
        assert_eq!(Kind::Event, Kind::Event);
    }

    #[test]
    fn a_syntax_error_is_reported_with_the_file() {
        let result = declarations("broken", "declare module 'vscode' { export class {");
        assert!(matches!(result, Err(Error::Syntax { name, .. }) if name == "broken"));
    }

    #[test]
    fn a_nested_namespace_is_refused() {
        let source = "declare module 'vscode' { export namespace a { export namespace b {} } }";
        assert!(matches!(
            declarations("n", source),
            Err(Error::NestedNamespace(_))
        ));
    }
}
