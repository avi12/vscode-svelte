//! What a `CommonJS` module cannot do, found before it is written as one.

use oxc_ast::ast::{
    ArrowFunctionExpression, AwaitExpression, ForOfStatement, Function, ImportMeta, Program,
    VariableDeclaration, VariableDeclarationKind,
};
use oxc_ast_visit::{walk, Visit};
use oxc_semantic::ScopeFlags;
use oxc_span::Span;

use crate::install::transpile::diagnostic::Diagnostic;

const TOP_LEVEL_AWAIT: &str =
    "top-level await cannot be written as CommonJS; wrap it in an async function";
const IMPORT_META: &str = "import.meta does not exist in CommonJS; use __filename or __dirname";

struct Guard<'s> {
    source: &'s str,
    /// How many functions the walk is inside.
    depth: usize,
    found: Vec<Diagnostic>,
}

impl Guard<'_> {
    fn reject(&mut self, span: Span, message: &str) {
        self.found
            .push(Diagnostic::spanning(self.source, span, message));
    }
}

impl Guard<'_> {
    /// Whether the visit is outside every function.
    const fn is_top_level(&self) -> bool {
        self.depth == 0
    }
}

impl<'a> Visit<'a> for Guard<'_> {
    fn visit_function(&mut self, it: &Function<'a>, flags: ScopeFlags) {
        self.depth += 1;
        walk::walk_function(self, it, flags);
        self.depth -= 1;
    }

    fn visit_arrow_function_expression(&mut self, it: &ArrowFunctionExpression<'a>) {
        self.depth += 1;
        walk::walk_arrow_function_expression(self, it);
        self.depth -= 1;
    }

    fn visit_await_expression(&mut self, it: &AwaitExpression<'a>) {
        if self.is_top_level() {
            self.reject(it.span, TOP_LEVEL_AWAIT);
        }
        walk::walk_await_expression(self, it);
    }

    fn visit_for_of_statement(&mut self, it: &ForOfStatement<'a>) {
        let is_top_level_await = it.r#await && self.is_top_level();
        if is_top_level_await {
            self.reject(it.span, TOP_LEVEL_AWAIT);
        }
        walk::walk_for_of_statement(self, it);
    }

    fn visit_variable_declaration(&mut self, it: &VariableDeclaration<'a>) {
        let is_top_level_await =
            it.kind == VariableDeclarationKind::AwaitUsing && self.is_top_level();
        if is_top_level_await {
            self.reject(it.span, TOP_LEVEL_AWAIT);
        }
        walk::walk_variable_declaration(self, it);
    }

    fn visit_import_meta(&mut self, it: &ImportMeta) {
        self.reject(it.span, IMPORT_META);
    }
}

/// The places `program` uses what `CommonJS` lacks.
pub(super) fn check(program: &Program<'_>, source: &str) -> Vec<Diagnostic> {
    let mut guard = Guard {
        source,
        depth: 0,
        found: Vec::new(),
    };
    guard.visit_program(program);
    guard.found
}
