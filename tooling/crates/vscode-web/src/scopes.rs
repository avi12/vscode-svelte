//! Where a host module suspends, rewritten for the web runner, which carries the scope of the
//! suspending code over it. The scopes are lost whenever code resumes, so each way it can resume
//! puts them back:
//!
//! - after `await` and `yield`: as the value arrives
//! - in `catch` and `finally`: a rejected promise brings no value
//! - in each iteration of a `for await`, and once it ends, which awaits the iterator's `return`
//! - after `await using`: a resource declared just before it is disposed of right after it

mod edits;

use oxc_allocator::Allocator;
use oxc_ast::ast::{
    ArrowFunctionExpression, AwaitExpression, Declaration, ForOfStatement, ForStatement,
    ForStatementInit, ForStatementLeft, Function, LabeledStatement, ReturnStatement, Statement,
    TryStatement, VariableDeclaration, YieldExpression,
};
use oxc_ast_visit::{walk, Visit};
use oxc_parser::Parser;
use oxc_semantic::ScopeFlags;
use oxc_span::{GetSpan, SourceType, Span};

use edits::Edits;

/// The words around which the parser is run for a function's body, which a top-level `return` or
/// `await` is part of.
const WRAP_START: &str = "async()=>{";
const WRAP_END: &str = "\n}";
/// What names the scopes kept for one statement, followed by its position.
const KEPT_SCOPES: &str = "__vscode_svelte_scopes_";

/// The names of the two functions the rewritten code calls, which the web runner provides.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Hooks<'h> {
    /// Takes the scopes at a suspension.
    pub(crate) pause: &'h str,
    /// Puts them back at the resumption.
    pub(crate) resume: &'h str,
}

impl Hooks<'_> {
    /// Opens a block that keeps the scopes of the statement at `position` as `scopes`.
    fn keep(self, scopes: &str) -> String {
        format!("{{const {scopes}={}();", self.pause)
    }

    /// Puts `scopes` back.
    fn restore(self, scopes: &str) -> String {
        format!("{}({scopes});", self.resume)
    }

    /// Declares a resource that puts the scopes back once what is declared after it was disposed
    /// of, which is before the block goes on to whatever follows it. Its method is one of its own:
    /// V8 13.8 refuses a bound function.
    fn guard(self, position: u32) -> String {
        format!(
            "using {}={{kept:{}(),[Symbol.dispose](){{{}(this.kept);}}}};",
            kept_at(position),
            self.pause,
            self.resume
        )
    }
}

fn kept_at(position: u32) -> String {
    format!("{KEPT_SCOPES}{position}")
}

/// Why a module could not be rewritten.
#[derive(Debug, thiserror::Error)]
pub(crate) enum Error {
    /// The parser found nothing it can read.
    #[error("{0}")]
    Syntax(String),
}

/// What is known of the function whose body is walked.
#[derive(Debug, Default, Clone, Copy)]
struct Suspending {
    /// How many places it suspends at so far.
    count: usize,
    is_async_generator: bool,
}

/// The labels of the statement about to be walked.
#[derive(Debug, Default)]
struct Labels {
    /// Where the first one starts.
    start: Option<u32>,
    /// As they are written before the statement.
    names: String,
}

struct Finder<'h> {
    hooks: Hooks<'h>,
    source: &'h str,
    edits: Edits,
    labels: Labels,
    function: Suspending,
}

impl Finder<'_> {
    fn suspension(&mut self) {
        self.function.count = self.function.count.saturating_add(1);
    }

    fn open_suspension(&mut self, span: Span) {
        self.suspension();
        self.edits.insert(
            span.start,
            format!("{}({}(),", self.hooks.resume, self.hooks.pause),
        );
    }

    fn close_suspension(&mut self, span: Span) {
        self.edits.insert(span.end, ")");
    }

    /// The line breaks from `start` to `end`, which stay when the code there goes.
    fn line_breaks(&self, start: u32, end: u32) -> String {
        let range = usize::try_from(start).ok().zip(usize::try_from(end).ok());
        let text = range.and_then(|(start, end)| self.source.get(start..end));
        text.unwrap_or_default()
            .chars()
            .filter(|letter| *letter == '\n')
            .collect()
    }

    /// `for (using x = f(); …; …) body` as `{using x = f();for (; …; …) body}`, which is what it
    /// means: V8 before 15 disposes of the resource after each iteration instead of at the end.
    fn hoist<'a>(
        &mut self,
        statement: &ForStatement<'a>,
        declaration: &VariableDeclaration<'a>,
        labels: &Labels,
    ) {
        let start = labels.start.unwrap_or(statement.span.start);
        let guard = if declaration.kind.is_await_using() {
            self.suspension();
            self.hooks.guard(start)
        } else {
            String::new()
        };
        let line_breaks = self.line_breaks(start, declaration.span.start);
        self.edits.replace(
            start,
            declaration.span.start,
            format!("{{{line_breaks}{guard}"),
        );
        self.visit_variable_declaration(declaration);
        self.edits
            .insert(declaration.span.end, format!(";{}for (", labels.names));
        if let Some(test) = &statement.test {
            self.visit_expression(test);
        }
        if let Some(update) = &statement.update {
            self.visit_expression(update);
        }
        self.visit_statement(&statement.body);
        self.edits.insert(statement.span.end, "}");
    }
}

impl<'a> Visit<'a> for Finder<'_> {
    fn visit_function(&mut self, it: &Function<'a>, flags: ScopeFlags) {
        let own = Suspending {
            count: 0,
            is_async_generator: it.r#async && it.generator,
        };
        let outer = std::mem::replace(&mut self.function, own);
        walk::walk_function(self, it, flags);
        self.function = outer;
    }

    fn visit_arrow_function_expression(&mut self, it: &ArrowFunctionExpression<'a>) {
        let outer = std::mem::take(&mut self.function);
        walk::walk_arrow_function_expression(self, it);
        self.function = outer;
    }

    fn visit_await_expression(&mut self, it: &AwaitExpression<'a>) {
        self.open_suspension(it.span);
        walk::walk_await_expression(self, it);
        self.close_suspension(it.span);
    }

    fn visit_yield_expression(&mut self, it: &YieldExpression<'a>) {
        self.open_suspension(it.span);
        walk::walk_yield_expression(self, it);
        self.close_suspension(it.span);
    }

    /// An async generator awaits what it returns.
    fn visit_return_statement(&mut self, it: &ReturnStatement<'a>) {
        let is_awaited = self.function.is_async_generator && it.argument.is_some();
        if is_awaited {
            self.suspension();
        }
        walk::walk_return_statement(self, it);
    }

    /// `await using` as a statement of its own; the heads of the loops do not come here.
    fn visit_declaration(&mut self, it: &Declaration<'a>) {
        let is_disposing = matches!(
            it,
            Declaration::VariableDeclaration(declared) if declared.kind.is_await_using()
        );
        if is_disposing {
            self.suspension();
            let start = it.span().start;
            self.edits.insert(start, self.hooks.guard(start));
        }
        walk::walk_declaration(self, it);
    }

    /// Each further resource of one `await using` gets a declaration of its own, for a guard before
    /// it: the resource ahead of it is disposed of after it.
    fn visit_variable_declaration(&mut self, it: &VariableDeclaration<'a>) {
        let mut ahead: Option<Span> = None;
        for declarator in &it.declarations {
            let start = declarator.span.start;
            if let Some(ahead) = ahead.filter(|_| it.kind.is_await_using()) {
                let line_breaks = self.line_breaks(ahead.end, start);
                let guard = self.hooks.guard(start);
                self.edits.replace(
                    ahead.end,
                    start,
                    format!(";{line_breaks}{guard}{} ", it.kind.as_str()),
                );
            }
            self.visit_variable_declarator(declarator);
            ahead = Some(declarator.span);
        }
    }

    fn visit_try_statement(&mut self, it: &TryStatement<'a>) {
        let scopes = kept_at(it.span.start);
        let restore = self.hooks.restore(&scopes);
        let before = self.function.count;
        let opening = self.edits.reserve(it.span.start);
        self.visit_block_statement(&it.block);
        if let Some(handler) = &it.handler {
            let is_block_suspending = self.function.count > before;
            if is_block_suspending {
                let inside = handler.body.span.start.saturating_add(1);
                self.edits.insert(inside, restore.as_str());
            }
            self.visit_catch_clause(handler);
        }
        let is_suspending = self.function.count > before;
        if let Some(finalizer) = &it.finalizer {
            if is_suspending {
                let inside = finalizer.span.start.saturating_add(1);
                self.edits.insert(inside, restore.as_str());
            }
            self.visit_block_statement(finalizer);
        }
        if is_suspending {
            self.edits.fill(opening, self.hooks.keep(&scopes));
            self.edits.insert(it.span.end, "}");
        }
    }

    fn visit_for_statement(&mut self, it: &ForStatement<'a>) {
        let labels = std::mem::take(&mut self.labels);
        match &it.init {
            Some(ForStatementInit::VariableDeclaration(declared)) if declared.kind.is_using() => {
                self.hoist(it, declared, &labels);
            }
            _ => walk::walk_for_statement(self, it),
        }
    }

    /// The scopes are kept around the whole statement, labels included, and put back as each
    /// iteration resumes and however the loop is left.
    fn visit_for_of_statement(&mut self, it: &ForOfStatement<'a>) {
        let labels = std::mem::take(&mut self.labels);
        let is_disposing = matches!(
            &it.left,
            ForStatementLeft::VariableDeclaration(declared) if declared.kind.is_await_using()
        );
        let is_plain = !it.r#await && !is_disposing;
        if is_plain {
            walk::walk_for_of_statement(self, it);
            return;
        }

        self.suspension();
        let start = labels.start.unwrap_or(it.span.start);
        let scopes = kept_at(start);
        let restore = self.hooks.restore(&scopes);
        let body = it.body.span();
        self.edits
            .insert(start, format!("{}try{{", self.hooks.keep(&scopes)));
        self.visit_for_statement_left(&it.left);
        self.visit_expression(&it.right);
        self.edits.insert(body.start, format!("{{{restore}"));
        self.visit_statement(&it.body);
        self.edits.insert(body.end, "}");
        self.edits
            .insert(it.span.end, format!("}}finally{{{restore}}}}}"));
    }

    fn visit_labeled_statement(&mut self, it: &LabeledStatement<'a>) {
        let mut labels = std::mem::take(&mut self.labels);
        let is_kept = matches!(
            it.body,
            Statement::ForStatement(_)
                | Statement::ForOfStatement(_)
                | Statement::LabeledStatement(_)
        );
        if is_kept {
            labels.start.get_or_insert(it.span.start);
            labels.names.push_str(&it.label.name);
            labels.names.push(':');
            self.labels = labels;
        }
        walk::walk_labeled_statement(self, it);
    }
}

/// `code`, the body of an async function, rewritten so that the scopes it runs in hold wherever it
/// resumes; no line moves.
pub(crate) fn keep_scope_over_awaits(code: &str, hooks: Hooks<'_>) -> Result<String, Error> {
    let wrapped = format!("{WRAP_START}{code}{WRAP_END}");
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, &wrapped, SourceType::mjs())
        .with_options(oxc_parser::ParseOptions {
            preserve_parens: false,
            ..oxc_parser::ParseOptions::default()
        })
        .parse();
    if parsed.diagnostics.has_errors() {
        let first = parsed.diagnostics.iter().next().map(ToString::to_string);
        return Err(Error::Syntax(first.unwrap_or_default()));
    }

    let mut finder = Finder {
        hooks,
        source: &wrapped,
        edits: Edits::default(),
        labels: Labels::default(),
        function: Suspending::default(),
    };
    finder.visit_program(&parsed.program);
    let rewritten = finder.edits.apply(&wrapped);
    let end = rewritten.len().saturating_sub(WRAP_END.len());
    Ok(rewritten
        .get(WRAP_START.len()..end)
        .unwrap_or_default()
        .to_owned())
}

#[cfg(test)]
mod tests;
