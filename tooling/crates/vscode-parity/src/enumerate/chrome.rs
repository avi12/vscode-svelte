//! A snapshot of the `chrome.*` namespaces, taken from an `@types/chrome` that is already on
//! disk. This repository does not depend on it, so the snapshot is committed:
//! `vscode-dev parity snapshot <path to @types/chrome>`.

use std::collections::{BTreeMap, BTreeSet};

use oxc_allocator::Allocator;
use oxc_ast::ast::{Declaration, Statement, TSNamespaceDeclaration, TSNamespaceDeclarationBody};
use serde::Deserialize;

use crate::enumerate::{declaration_of, declared_names, parse};
use crate::error::{Error, Result};

const CHROME_NAMESPACE: &str = "chrome";

/// The members each namespace holds, by its dotted name.
type Namespaces = BTreeMap<String, BTreeSet<String>>;

fn members_of(declaration: Option<&Declaration<'_>>, source: &str) -> Vec<String> {
    let Some(found) = declaration else {
        return Vec::new();
    };
    // Interfaces, classes and types are for the compiler: only what exists at runtime counts
    if matches!(found, Declaration::ClassDeclaration(_)) {
        return Vec::new();
    }
    declared_names(found, source)
        .into_iter()
        .map(str::to_owned)
        .collect()
}

fn walk(node: &TSNamespaceDeclaration<'_>, trail: &[String], source: &str, into: &mut Namespaces) {
    match &node.body {
        // `namespace system.cpu` parses as a namespace within a namespace
        TSNamespaceDeclarationBody::TSNamespaceDeclaration(body) => {
            let mut deeper = trail.to_vec();
            deeper.push(body.id.name.to_string());
            walk(body, &deeper, source, into);
        }
        TSNamespaceDeclarationBody::TSModuleBlock(block) => {
            for statement in &block.body {
                walk_statement(statement, trail, source, into);
            }
        }
    }
}

fn walk_statement(
    statement: &Statement<'_>,
    trail: &[String],
    source: &str,
    into: &mut Namespaces,
) {
    let declaration = declaration_of(statement);
    if let Some(Declaration::TSNamespaceDeclaration(inner)) = declaration {
        let mut deeper = trail.to_vec();
        deeper.push(inner.id.name.trim_start_matches('_').to_owned());
        walk(inner, &deeper, source, into);
        return;
    }
    if trail.is_empty() {
        return;
    }
    into.entry(trail.join("."))
        .or_default()
        .extend(members_of(declaration, source));
}

/// The namespaces of the `index.d.ts` text `source`, with the members of each.
fn namespaces(source: &str) -> Result<Namespaces> {
    let allocator = Allocator::default();
    let program = parse(&allocator, "@types/chrome", source)?;
    let mut found = Namespaces::new();
    for statement in &program.body {
        if let Some(Declaration::TSNamespaceDeclaration(root)) = declaration_of(statement) {
            let is_chrome = root.id.name == CHROME_NAMESPACE;
            if is_chrome {
                walk(root, &[], source, &mut found);
            }
        }
    }
    Ok(found)
}

#[derive(Deserialize)]
struct PackageVersion {
    version: String,
}

fn quoted(text: &str) -> Result<String> {
    serde_json::to_string(text).map_err(|source| Error::Data {
        name: "the snapshot",
        source,
    })
}

/// The text of the snapshot of an `@types/chrome` whose `index.d.ts` is `declarations` and whose
/// `package.json` is `package`.
pub(crate) fn snapshot(declarations: &str, package: &str) -> Result<String> {
    let PackageVersion { version } =
        serde_json::from_str(package).map_err(|source| Error::Data {
            name: "the package.json of @types/chrome",
            source,
        })?;
    let lines = namespaces(declarations)?
        .into_iter()
        .map(|(name, members)| {
            let joined = members.into_iter().collect::<Vec<_>>().join(" ");
            Ok(format!("    {}: {}", quoted(&name)?, quoted(&joined)?))
        })
        .collect::<Result<Vec<_>>>()?;
    Ok(format!(
        "{{\n  \"version\": {},\n  \"namespaces\": {{\n{}\n  }}\n}}\n",
        quoted(&version)?,
        lines.join(",\n")
    ))
}

#[cfg(test)]
mod tests {
    use crate::data::ChromeSnapshot;
    use crate::enumerate::chrome::snapshot;

    const DECLARATIONS: &str = "declare namespace chrome {
        export namespace system.cpu { export function getInfo(): void; }
        export namespace _alarms { export function create(): void; export const onAlarm: Event; export enum Mode { A } export interface Alarm {} export function clear(): void; }
        export namespace tabs { export const TAB_ID_NONE: -1; }
        export const top: number;
    }";

    #[test]
    fn snapshot_lists_runtime_members_of_each_namespace_sorted() {
        let text = snapshot(DECLARATIONS, r#"{"version":"1.2.3"}"#).unwrap();
        assert_eq!(
            text,
            "{\n  \"version\": \"1.2.3\",\n  \"namespaces\": {\n    \"alarms\": \"Mode clear create onAlarm\",\n    \"system.cpu\": \"getInfo\",\n    \"tabs\": \"TAB_ID_NONE\"\n  }\n}\n"
        );
        let read: ChromeSnapshot = serde_json::from_str(&text).unwrap();
        assert_eq!(read.version, "1.2.3");
    }
}
