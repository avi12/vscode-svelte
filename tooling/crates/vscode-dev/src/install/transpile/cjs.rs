//! `ECMAScript` module syntax, written as `CommonJS`.
//!
//! The input is plain JavaScript (the types are already gone). Only the module syntax is
//! rewritten, by replacing the text of each declaration, so every other byte stays as it was.
//!
//! - `import` becomes `const ... = require(...)`: a binding is a copy of what the module exported
//!   when it was required, not a live one, which only a cycle of modules can tell apart
//! - a default import reads `default` of a module that says `__esModule`, else the module itself,
//!   so a `.cjs` module that sets `module.exports` to one thing imports as that thing
//! - `export` becomes `exports.name = name`, after the declaration, but for a function, which is
//!   assigned at the top, as the language hoists it
//! - a relative `.ts` specifier names the `.cjs` it is compiled to, also in a `require` call, which
//!   a module makes where it loads another one only when first used

use std::path::Path;

use oxc_allocator::Allocator;
use oxc_ast::ast::{
    Argument, CallExpression, Declaration, ExportAllDeclaration, ExportDeclaration,
    ExportDefaultDeclaration, ExportDefaultDeclarationKind, ExportFromDeclaration,
    ExportNamedDeclaration, ExportSpecifier, Expression, ImportDeclaration,
    ImportDeclarationSpecifier, ImportExpression, Program, Statement,
};
use oxc_ast_visit::{walk, Visit};
use oxc_parser::Parser;
use oxc_span::{GetSpan, SourceType, Span};

use crate::install::transpile::diagnostic::{Diagnostic, Failure};
use crate::install::transpile::names::{access, is_default, key};

const HEADER: &str =
    "\"use strict\";\nObject.defineProperty(exports, \"__esModule\", { value: true });\n";
const INTEROP_DEFAULT: &str =
    "const __interopDefault = (found) => (found && found.__esModule ? found.default : found);\n";
const EXPORT_STAR: &str = "const __exportStar = (found, target) => { for (const name of Object.keys(found)) { if (name !== \"default\" && name !== \"__esModule\" && !Object.hasOwn(target, name)) { Object.defineProperty(target, name, { enumerable: true, get: () => found[name] }); } } };\n";
const SOURCE_EXTENSION: &str = ".ts";
const REQUIRE: &str = "require";
const RUNTIME_ALIAS: &str = "#runtime/";
/// The last line of every compiled module, by which the loader tells one that was cut short
/// (`host/guard/graph.ts`).
const COMPLETE_MARK: &str = "
// @complete
";
const OUTPUT_EXTENSION: &str = ".cjs";

/// The text between `start` and `end` of the source replaced by `text`.
struct Edit {
    start: usize,
    end: usize,
    text: String,
}

/// What is needed from the file's top, and the edits.
#[derive(Default)]
struct Rewrite {
    edits: Vec<Edit>,
    /// Assignments that run before anything else: those of functions
    hoisted: Vec<String>,
    is_default_read: bool,
    is_star_exported: bool,
    /// Names the temporaries that hold a required module
    modules: usize,
}

/// The folders above a module that are the runtime's own path: `src`, `runtime` and its file name.
const RUNTIME_ROOT_PARTS: usize = 3;

/// The way from the folder of `file` up to the runtime's, which [`RUNTIME_ALIAS`] names.
fn to_runtime(file: &Path) -> String {
    let parts: Vec<_> = file
        .components()
        .map(std::path::Component::as_os_str)
        .collect();
    let root = parts.windows(2).rposition(
        |pair| matches!(pair, [source, runtime] if *source == "src" && *runtime == "runtime"),
    );
    let depth = root.map_or(0, |found| {
        parts.len().saturating_sub(found + RUNTIME_ROOT_PARTS)
    });
    let is_at_root = depth == 0;
    if is_at_root {
        return "./".to_owned();
    }
    "../".repeat(depth)
}

/// `raw`, a quoted string in the source, naming the compiled file when it names a relative `.ts`,
/// or one of the runtime by its alias, which the installed copy resolves only relatively.
fn compiled(raw: &str, climb: &str) -> String {
    let mut chars = raw.chars();
    let (Some(open), Some(close)) = (chars.next(), chars.next_back()) else {
        return raw.to_owned();
    };
    let inner = chars.as_str();
    let Some(stem) = inner.strip_suffix(SOURCE_EXTENSION) else {
        return raw.to_owned();
    };
    if let Some(named) = stem.strip_prefix(RUNTIME_ALIAS) {
        return format!("{open}{climb}{named}{OUTPUT_EXTENSION}{close}");
    }
    let is_relative = stem.starts_with("./") || stem.starts_with("../");
    if is_relative {
        return format!("{open}{stem}{OUTPUT_EXTENSION}{close}");
    }
    raw.to_owned()
}

fn offsets(span: Span) -> (usize, usize) {
    let to_index = |offset: u32| usize::try_from(offset).unwrap_or(usize::MAX);
    (to_index(span.start), to_index(span.end))
}

struct Emitter<'s> {
    source: &'s str,
    climb: String,
    rewrite: Rewrite,
}

impl Emitter<'_> {
    fn replace(&mut self, span: Span, text: String) {
        let (start, end) = offsets(span);
        self.rewrite.edits.push(Edit { start, end, text });
    }

    fn insert_at(&mut self, offset: u32, text: String) {
        self.replace(Span::new(offset, offset), text);
    }

    /// The statement's own `export ...` words, up to what it declares.
    fn drop_prefix(&mut self, statement: Span, declared: Span, text: &str) {
        self.replace(Span::new(statement.start, declared.start), text.to_owned());
    }

    fn quoted(&self, span: Span) -> String {
        compiled(span.source_text(self.source), &self.climb)
    }

    fn module(&mut self) -> String {
        let name = format!("__m{}", self.rewrite.modules);
        self.rewrite.modules += 1;
        name
    }

    fn import(&mut self, declaration: &ImportDeclaration<'_>) {
        let required = format!("require({})", self.quoted(declaration.source.span));
        let specifiers: &[ImportDeclarationSpecifier<'_>] = declaration
            .specifiers
            .as_ref()
            .map_or(&[], |found| found.as_slice());
        let mut defaults = Vec::new();
        let mut namespaces = Vec::new();
        let mut named = Vec::new();
        for specifier in specifiers {
            match specifier {
                ImportDeclarationSpecifier::ImportDefaultSpecifier(found) => {
                    defaults.push(found.local.name.as_str());
                }
                ImportDeclarationSpecifier::ImportNamespaceSpecifier(found) => {
                    namespaces.push(found.local.name.as_str());
                }
                ImportDeclarationSpecifier::ImportSpecifier(found) => {
                    let imported = found.imported.name();
                    let local = found.local.name.as_str();
                    if is_default(imported.as_str()) {
                        defaults.push(local);
                    } else {
                        named.push(format!("{}: {local}", key(imported.as_str())));
                    }
                }
            }
        }
        let forms = [
            !defaults.is_empty(),
            !namespaces.is_empty(),
            !named.is_empty(),
        ];
        let is_one_form = forms.iter().filter(|is_used| **is_used).count() <= 1;
        let is_single = is_one_form && defaults.len() <= 1 && namespaces.len() <= 1;
        let (prelude, from) = if is_single {
            (String::new(), required.clone())
        } else {
            let name = self.module();
            (format!("const {name} = {required}; "), name)
        };
        let mut parts = Vec::new();
        for local in &namespaces {
            parts.push(format!("const {local} = {from};"));
        }
        for local in &defaults {
            self.rewrite.is_default_read = true;
            parts.push(format!("const {local} = __interopDefault({from});"));
        }
        if !named.is_empty() {
            parts.push(format!("const {{ {} }} = {from};", named.join(", ")));
        }
        let text = if parts.is_empty() {
            format!("{required};")
        } else {
            format!("{prelude}{}", parts.join(" "))
        };
        self.replace(declaration.span, text);
    }

    fn declared_names(declaration: &Declaration<'_>) -> Vec<String> {
        match declaration {
            Declaration::VariableDeclaration(variables) => variables
                .declarations
                .iter()
                .flat_map(|declarator| declarator.id.get_binding_identifiers())
                .map(|found| found.name.as_str().to_owned())
                .collect(),
            Declaration::ClassDeclaration(class) => class
                .id
                .iter()
                .map(|found| found.name.as_str().to_owned())
                .collect(),
            Declaration::FunctionDeclaration(function) => function
                .id
                .iter()
                .map(|found| found.name.as_str().to_owned())
                .collect(),
            _ => Vec::new(),
        }
    }

    fn export_declared(&mut self, statement: &ExportDeclaration<'_>) {
        let declaration = &statement.declaration;
        let names = Self::declared_names(declaration);
        self.drop_prefix(statement.span, declaration.span(), "");
        if matches!(declaration, Declaration::FunctionDeclaration(_)) {
            let hoisted = names.iter().map(|name| format!("exports.{name} = {name};"));
            self.rewrite.hoisted.extend(hoisted);
            return;
        }
        let assigned = names
            .iter()
            .map(|name| {
                format!(
                    "
exports.{name} = {name};"
                )
            })
            .collect::<Vec<_>>()
            .concat();
        self.insert_at(statement.span.end, assigned);
    }

    /// The assignments of `specifiers`, each read as `value_of` says from the module.
    fn assignments(
        &mut self,
        specifiers: &[ExportSpecifier<'_>],
        module: Option<&str>,
    ) -> Vec<String> {
        let mut parts = Vec::new();
        for specifier in specifiers {
            let local = specifier.local.name();
            let value = match module {
                Some(name) if is_default(local.as_str()) => {
                    self.rewrite.is_default_read = true;
                    format!("__interopDefault({name})")
                }
                Some(name) => format!("{name}{}", access(local.as_str())),
                None => local.as_str().to_owned(),
            };
            let exported = specifier.exported.name();
            parts.push(format!("exports{} = {value};", access(exported.as_str())));
        }
        parts
    }

    fn export_named(&mut self, statement: &ExportNamedDeclaration<'_>) {
        let parts = self.assignments(&statement.specifiers, None);
        self.replace(statement.span, parts.join(" "));
    }

    fn export_from(&mut self, statement: &ExportFromDeclaration<'_>) {
        let name = self.module();
        let required = self.quoted(statement.source.span);
        let mut parts = vec![format!("const {name} = require({required});")];
        parts.extend(self.assignments(&statement.specifiers, Some(&name)));
        self.replace(statement.span, parts.join(" "));
    }

    fn export_default(&mut self, statement: &ExportDefaultDeclaration<'_>) {
        let declared = statement.declaration.span();
        let named = match &statement.declaration {
            ExportDefaultDeclarationKind::FunctionDeclaration(function) => function.id.as_ref(),
            ExportDefaultDeclarationKind::ClassDeclaration(class) => class.id.as_ref(),
            _ => None,
        };
        let is_function = matches!(
            statement.declaration,
            ExportDefaultDeclarationKind::FunctionDeclaration(_)
        );
        match (named, is_function) {
            (Some(id), true) => {
                self.drop_prefix(statement.span, declared, "");
                let name = id.name.as_str();
                self.rewrite
                    .hoisted
                    .push(format!("exports.default = {name};"));
            }
            (Some(id), false) => {
                self.drop_prefix(statement.span, declared, "");
                let name = id.name.as_str();
                self.insert_at(statement.span.end, format!("\nexports.default = {name};"));
            }
            (None, _) => {
                self.drop_prefix(statement.span, declared, "exports.default = ");
                let (_, end) = offsets(statement.span);
                let is_ended = self
                    .source
                    .get(..end)
                    .is_some_and(|text| text.ends_with(';'));
                if !is_ended {
                    self.insert_at(statement.span.end, ";".to_owned());
                }
            }
        }
    }

    fn export_all(&mut self, statement: &ExportAllDeclaration<'_>) {
        let required = format!("require({})", self.quoted(statement.source.span));
        let text = if let Some(exported) = &statement.exported {
            format!("exports{} = {required};", access(exported.name().as_str()))
        } else {
            self.rewrite.is_star_exported = true;
            format!("__exportStar({required}, exports);")
        };
        self.replace(statement.span, text);
    }

    fn statements(&mut self, program: &Program<'_>) {
        for statement in &program.body {
            match statement {
                Statement::ImportDeclaration(found) => self.import(found),
                Statement::ExportDeclaration(found) => self.export_declared(found),
                Statement::ExportNamedDeclaration(found) => self.export_named(found),
                Statement::ExportFromDeclaration(found) => self.export_from(found),
                Statement::ExportDefaultDeclaration(found) => self.export_default(found),
                Statement::ExportAllDeclaration(found) => self.export_all(found),
                _ => {}
            }
        }
    }
}

impl<'a> Visit<'a> for Emitter<'_> {
    fn visit_import_expression(&mut self, it: &ImportExpression<'a>) {
        if let Expression::StringLiteral(literal) = &it.source {
            let text = self.quoted(literal.span);
            self.replace(literal.span, text);
        }
        walk::walk_import_expression(self, it);
    }

    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        if it.callee.is_specific_id(REQUIRE) {
            if let Some(Argument::StringLiteral(literal)) = it.arguments.first() {
                let text = self.quoted(literal.span);
                self.replace(literal.span, text);
            }
        }
        walk::walk_call_expression(self, it);
    }
}

/// `source` with `edits` applied, and `header` before it.
fn apply(source: &str, mut edits: Vec<Edit>, header: &str) -> String {
    edits.sort_by_key(|edit| (edit.start, edit.end));
    let mut written = String::with_capacity(source.len() + header.len());
    written.push_str(header);
    let mut cursor = 0;
    for edit in edits {
        written.push_str(source.get(cursor..edit.start).unwrap_or_default());
        written.push_str(&edit.text);
        cursor = edit.end;
    }
    written.push_str(source.get(cursor..).unwrap_or_default());
    written
}

/// The module `source`, which holds no types, as `CommonJS`.
pub(super) fn to_commonjs(source: &str, file: &Path) -> Result<String, Failure> {
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, source, SourceType::mjs()).parse();
    if parsed.diagnostics.has_errors() {
        let found = parsed
            .diagnostics
            .iter()
            .map(|one| Diagnostic::from_oxc(source, one))
            .collect();
        return Err(Failure::new(file, found));
    }
    let mut emitter = Emitter {
        source,
        climb: to_runtime(file),
        rewrite: Rewrite::default(),
    };
    emitter.statements(&parsed.program);
    emitter.visit_program(&parsed.program);
    let rewrite = emitter.rewrite;
    let mut header = String::from(HEADER);
    if rewrite.is_default_read {
        header.push_str(INTEROP_DEFAULT);
    }
    if rewrite.is_star_exported {
        header.push_str(EXPORT_STAR);
    }
    for assignment in &rewrite.hoisted {
        header.push_str(assignment);
        header.push('\n');
    }
    let mut written = apply(source, rewrite.edits, &header);
    written.push_str(COMPLETE_MARK);
    Ok(written)
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use crate::install::transpile::cjs::{compiled, to_runtime};

    #[test]
    fn a_relative_ts_specifier_names_its_cjs() {
        assert_eq!(compiled("\"./a.ts\"", "./"), "\"./a.cjs\"");
        assert_eq!(compiled("'../b/c.ts'", "./"), "'../b/c.cjs'");
        assert_eq!(compiled("\"zod\"", "./"), "\"zod\"");
        assert_eq!(compiled("\"./a.cjs\"", "./"), "\"./a.cjs\"");
        assert_eq!(compiled("\"pkg/x.ts\"", "./"), "\"pkg/x.ts\"");
    }

    #[test]
    fn the_runtime_alias_is_resolved_from_the_modules_folder() {
        let climb = to_runtime(Path::new("/f/src/runtime/live/kept/a.ts"));
        assert_eq!(
            compiled("\"#runtime/swap/kernel.ts\"", &climb),
            "\"../../swap/kernel.cjs\""
        );
        assert_eq!(to_runtime(Path::new("/f/src/runtime/loader.ts")), "./");
    }
}
