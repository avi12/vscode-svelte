//! Every runtime entry point of the `vscode` module, parsed from the installed types. Interfaces
//! and type aliases are not rows (they exist only for the compiler), except the objects the editor
//! hands an extension.

use indexmap::IndexSet;
use oxc_allocator::Allocator;
use oxc_ast::ast::{Declaration, Statement, TSNamespaceDeclarationBody};

use crate::data::ROOT_NAMESPACE;
use crate::enumerate::{declaration_of, declared_names, parse, signature_name};
use crate::error::Result;

/// Interfaces whose members are entry points: the editor hands an extension these objects.
const HANDED_INTERFACES: [&str; 6] = [
    "ExtensionContext",
    "Memento",
    "SecretStorage",
    "Clipboard",
    "FileSystem",
    "Webview",
];

fn id_of(namespace: &str, name: &str) -> String {
    let is_root = namespace == ROOT_NAMESPACE;
    if is_root {
        name.to_owned()
    } else {
        format!("{namespace}.{name}")
    }
}

fn walk(statements: &[Statement<'_>], namespace: &str, source: &str, into: &mut IndexSet<String>) {
    for statement in statements {
        match declaration_of(statement) {
            Some(Declaration::TSExternalModuleDeclaration(module)) => {
                let body = module
                    .body
                    .as_ref()
                    .map_or(&[][..], |block| &block.body[..]);
                walk(
                    body,
                    module.id.value.as_str().unwrap_or_default(),
                    source,
                    into,
                );
            }
            Some(Declaration::TSNamespaceDeclaration(nested)) => {
                if let TSNamespaceDeclarationBody::TSModuleBlock(block) = &nested.body {
                    walk(&block.body, nested.id.name.as_str(), source, into);
                }
            }
            Some(Declaration::TSInterfaceDeclaration(item))
                if HANDED_INTERFACES.contains(&item.id.name.as_str()) =>
            {
                for signature in &item.body.body {
                    let name = signature_name(signature, source).unwrap_or_default();
                    if !name.is_empty() {
                        into.insert(id_of(item.id.name.as_str(), &name));
                    }
                }
            }
            Some(other) => {
                for name in declared_names(other, source) {
                    into.insert(id_of(namespace, name));
                }
            }
            None => {}
        }
    }
}

/// The ids of the members of the `@types/vscode` that `source` is, in the order it declares them.
pub(crate) fn members(source: &str) -> Result<IndexSet<String>> {
    let allocator = Allocator::default();
    let program = parse(&allocator, "@types/vscode", source)?;
    let mut found = IndexSet::new();
    walk(&program.body, ROOT_NAMESPACE, source, &mut found);
    Ok(found)
}

#[cfg(test)]
mod tests {
    use crate::enumerate::vscode::members;

    const FIXTURE: &str = "declare module 'vscode' {
        export class Uri {}
        export enum ColorThemeKind { Light = 1 }
        export interface TextDocument { uri: Uri }
        export type Alias = string;
        export interface Event<T> {}
        export interface Memento { get<T>(key: string): T; update(key: string, value: any): void; readonly keys: string[] }
        export namespace window {
            export function showMessage(): void;
            export function showMessage(value: string): void;
            export const onDidChange: Event<void>;
            export let state: string | undefined;
        }
    }";

    #[test]
    fn lists_runtime_members_and_what_the_editor_hands_over() {
        let found: Vec<String> = members(FIXTURE).unwrap().into_iter().collect();
        assert_eq!(
            found,
            [
                "Uri",
                "ColorThemeKind",
                "Memento.get",
                "Memento.update",
                "Memento.keys",
                "window.showMessage",
                "window.onDidChange",
                "window.state"
            ]
        );
    }

    #[test]
    fn a_syntax_error_names_the_file() {
        let error = members("declare module 'vscode' { export class {").unwrap_err();
        assert!(error
            .to_string()
            .starts_with("@types/vscode does not parse"));
    }
}
