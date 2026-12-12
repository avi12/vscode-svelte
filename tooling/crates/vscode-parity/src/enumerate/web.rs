//! Every global of TypeScript's `lib.dom` and `lib.webworker`: runtime interfaces, namespaces,
//! global functions and variables. Interfaces with no global of their name (dictionaries, mixins)
//! do not exist at runtime and are left out.

use std::collections::{HashMap, HashSet};

use oxc_allocator::Allocator;
use oxc_ast::ast::{Declaration, TSInterfaceDeclaration};
use oxc_span::GetSpan;

use crate::enumerate::{declaration_of, parse, signature_name};
use crate::error::Result;

/// What a library is, by the name it is shipped as.
pub(crate) const LIBRARIES: [&str; 2] = ["dom", "webworker"];

/// What the libraries declare, by kind, and so which globals exist.
#[derive(Debug, Default)]
pub(crate) struct Globals {
    /// The type of each global variable, as written.
    variables: HashMap<String, String>,
    /// The members of each interface, from every declaration of it.
    members: HashMap<String, HashSet<String>>,
    parents: HashMap<String, HashSet<String>>,
    /// Functions and namespaces.
    callables: HashSet<String>,
    /// The global names, in order.
    pub(crate) names: Vec<String>,
}

/// `onclick` and the like: the handler properties of events the event's own interface already
/// stands for.
fn is_handler_property(name: &str) -> bool {
    name.strip_prefix("on")
        .is_some_and(|rest| !rest.is_empty() && rest.bytes().all(|byte| byte.is_ascii_lowercase()))
}

impl Globals {
    fn add_interface(&mut self, item: &TSInterfaceDeclaration<'_>, source: &str) {
        let name = item.id.name.as_str();
        let own = self.members.entry(name.to_owned()).or_default();
        for signature in &item.body.body {
            own.insert(signature_name(signature, source).unwrap_or_default());
        }
        let parents = self.parents.entry(name.to_owned()).or_default();
        for heritage in &item.extends {
            parents.insert(heritage.type_name.span().source_text(source).to_owned());
        }
    }

    /// Records what the library `source` declares.
    fn collect(&mut self, name: &str, source: &str) -> Result<()> {
        let allocator = Allocator::default();
        let program = parse(&allocator, name, source)?;
        for statement in &program.body {
            match declaration_of(statement) {
                Some(Declaration::VariableDeclaration(variable)) => {
                    for declarator in &variable.declarations {
                        let kind = declarator
                            .type_annotation
                            .as_ref()
                            .map_or("", |node| node.type_annotation.span().source_text(source));
                        self.variables.insert(
                            declarator.id.span().source_text(source).to_owned(),
                            kind.to_owned(),
                        );
                    }
                }
                Some(Declaration::FunctionDeclaration(function)) => {
                    if let Some(ident) = &function.id {
                        self.callables.insert(ident.name.to_string());
                    }
                }
                Some(Declaration::TSNamespaceDeclaration(namespace)) => {
                    self.callables.insert(namespace.id.name.to_string());
                }
                Some(Declaration::TSInterfaceDeclaration(item)) => {
                    self.add_interface(item, source);
                }
                _ => {}
            }
        }
        Ok(())
    }

    /// The globals the sources of the libraries `LIBRARIES` declare.
    pub(crate) fn read(sources: &[(&str, &str)]) -> Result<Self> {
        let mut globals = Self::default();
        for (name, source) in sources {
            globals.collect(name, source)?;
        }
        let mut names: HashSet<&str> = globals
            .variables
            .keys()
            .map(String::as_str)
            .filter(|name| !is_handler_property(name))
            .collect();
        names.extend(globals.callables.iter().map(String::as_str));
        let mut sorted: Vec<String> = names.into_iter().map(str::to_owned).collect();
        sorted.sort_unstable();
        globals.names = sorted;
        Ok(globals)
    }

    /// Whether `member` is one of `owner`, or of an interface it extends.
    fn has_member(&self, owner: &str, member: &str) -> bool {
        let mut owners = vec![owner.to_owned()];
        let mut index = 0;
        while let Some(current) = owners.get(index).cloned() {
            index += 1;
            for parent in self.parents.get(&current).into_iter().flatten() {
                if !owners.contains(parent) {
                    owners.push(parent.clone());
                }
            }
        }
        owners.iter().any(|kind| {
            self.members
                .get(kind)
                .is_some_and(|set| set.contains(member))
        })
    }

    /// Whether `reference`, a global or `Interface.member`, exists.
    pub(crate) fn is_in_library(&self, reference: &str) -> bool {
        let mut parts = reference.split('.');
        let owner = parts.next().unwrap_or_default();
        let Some(member) = parts.next() else {
            return self
                .names
                .binary_search_by(|name| name.as_str().cmp(owner))
                .is_ok();
        };
        if parts.next().is_some() {
            return false;
        }
        let kind = if self.members.contains_key(owner) {
            owner
        } else {
            self.variables.get(owner).map_or("", String::as_str)
        };
        self.callables.contains(owner) || self.has_member(kind, member)
    }
}

#[cfg(test)]
mod tests {
    use crate::enumerate::web::Globals;

    const DOM: &str = "
        interface EventTarget { addEventListener(): void; }
        interface Node extends EventTarget { readonly nodeName: string; }
        interface Document extends Node { hasFocus(): boolean; [Symbol.iterator](): void; }
        interface Mixin { only: number; }
        declare var Document: { prototype: Document; new(): Document };
        declare var document: Document;
        declare var onclick: (() => any) | null;
        declare function matchMedia(query: string): void;
        declare namespace CSS { function supports(): void; }
        type Alias = string;
    ";
    const WORKER: &str = "declare var self: WorkerGlobalScope; declare var Document: object;";

    fn globals() -> Globals {
        Globals::read(&[("dom", DOM), ("webworker", WORKER)]).unwrap()
    }

    #[test]
    fn names_are_the_variables_functions_and_namespaces_without_handlers() {
        assert_eq!(
            globals().names,
            ["CSS", "Document", "document", "matchMedia", "self"]
        );
    }

    #[test]
    fn a_reference_is_a_global_or_a_member_through_the_parents() {
        let found = globals();
        assert!(found.is_in_library("matchMedia"));
        assert!(!found.is_in_library("Mixin"));
        assert!(found.is_in_library("Document.hasFocus"));
        assert!(found.is_in_library("Document.addEventListener"));
        assert!(found.is_in_library("document.nodeName"));
        assert!(!found.is_in_library("Document.missing"));
        assert!(found.is_in_library("CSS.anything"));
        assert!(!found.is_in_library("Document.hasFocus.deeper"));
    }
}
