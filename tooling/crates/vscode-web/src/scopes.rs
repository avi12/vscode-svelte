//! Where a host module suspends, rewritten for the web runner, which carries the scope of the
//! suspending code over it. The scopes are lost whenever a promise has code resume, so each way it
//! can puts them back:
//!
//! - after `await`: as the value arrives
//! - in `catch` and `finally`: a rejected promise brings no value
//! - in each iteration of a `for await`, and once it ends, which awaits the iterator's `return`
//! - before a resource is disposed of, as a rejection may leave its block, and after an
//!   `await using`: by a resource declared just after or before it
//!
//! A `yield` resumes in the scope of whoever calls `next()`, as in Node, so nothing is put back
//! there: a generator that is not async is left as it is, and in one that is, what is kept from
//! before the `yield` becomes the scope of that caller.

mod edits;

use oxc_allocator::{Allocator, ArenaVec};
use oxc_ast::ast::{
    ArrowFunctionExpression, AwaitExpression, Declaration, ForOfStatement, ForStatement,
    ForStatementInit, ForStatementLeft, Function, LabeledStatement, ReturnStatement, Statement,
    TryStatement, VariableDeclaration, VariableDeclarationKind, YieldExpression,
};
use oxc_ast_visit::{walk, Visit};
use oxc_parser::Parser;
use oxc_semantic::ScopeFlags;
use oxc_span::{GetSpan, SourceType, Span};

use edits::{Edits, Slot};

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
        format!("{{let {scopes}={}();", self.pause)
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

/// Where the guard declared at `position` keeps its scopes.
fn guard_at(position: u32) -> String {
    format!("{}.kept", kept_at(position))
}

/// The declaration of resources that `statement` is.
fn resources_of<'s, 'a>(statement: &'s Statement<'a>) -> Option<&'s VariableDeclaration<'a>> {
    match statement {
        Statement::VariableDeclaration(declared) if declared.kind.is_using() => Some(declared),
        _ => None,
    }
}

/// Why a module could not be rewritten.
#[derive(Debug, thiserror::Error)]
pub(crate) enum Error {
    /// The parser found nothing it can read.
    #[error("{0}")]
    Syntax(String),
}

/// What is known of the function whose body is walked.
#[derive(Debug, Default)]
struct Suspending {
    /// How many places it suspends at so far.
    count: usize,
    is_async_generator: bool,
    /// Where scopes are kept that the code being walked may be left to.
    kept: Vec<String>,
}

/// The place of a guard that is needed if the code after it suspends.
#[derive(Debug)]
struct Awaited {
    slot: Slot,
    position: u32,
    /// How many suspensions came before it.
    before: usize,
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

    /// Takes the place of a guard at `position`, whose text goes at `offset`.
    fn await_guard(&mut self, offset: u32, position: u32) -> Awaited {
        self.function.kept.push(guard_at(position));
        Awaited {
            slot: self.edits.reserve(offset),
            position,
            before: self.function.count,
        }
    }

    /// Declares the guard if the code since suspends. After a declaration, which may lack its
    /// semicolon, or at the start of a block, where one does nothing.
    fn settle_guard(&mut self, awaited: &Awaited) {
        let has_suspended = self.function.count > awaited.before;
        if has_suspended {
            let guard = self.hooks.guard(awaited.position);
            self.edits.fill(awaited.slot, format!(";{guard}"));
        }
    }

    fn text(&self, start: u32, end: u32) -> &str {
        let range = usize::try_from(start).ok().zip(usize::try_from(end).ok());
        range
            .and_then(|(start, end)| self.source.get(start..end))
            .unwrap_or_default()
    }

    /// The line breaks from `start` to `end`, which stay when the code there goes.
    fn line_breaks(&self, start: u32, end: u32) -> String {
        self.text(start, end)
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
        let outside = self.function.kept.len();
        let guard = if declaration.kind.is_await_using() {
            self.suspension();
            self.function.kept.push(guard_at(start));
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
        let end = declaration.span.end;
        let awaited = self.await_guard(end, end);
        self.edits.insert(end, format!(";{}for (", labels.names));
        if let Some(test) = &statement.test {
            self.visit_expression(test);
        }
        if let Some(update) = &statement.update {
            self.visit_expression(update);
        }
        self.visit_statement(&statement.body);
        self.settle_guard(&awaited);
        self.function.kept.truncate(outside);
        self.edits.insert(statement.span.end, "}");
    }

    /// The body of a loop as a block, with what `scopes` names put back as each iteration starts,
    /// and a guard ahead of a resource that the head declares.
    fn loop_body(&mut self, statement: &ForOfStatement<'_>, restore: &str) {
        let body = statement.body.span();
        let is_declaring = matches!(
            &statement.left,
            ForStatementLeft::VariableDeclaration(declared) if declared.kind.is_using()
        );
        let outside = self.function.kept.len();
        self.edits.insert(body.start, format!("{{{restore}"));
        // Before the body, which may be a statement that keeps scopes itself
        let position = body.start.saturating_sub(1);
        let awaited = is_declaring.then(|| self.await_guard(body.start, position));
        self.visit_statement(&statement.body);
        if let Some(awaited) = awaited {
            self.settle_guard(&awaited);
        }
        self.function.kept.truncate(outside);
        self.edits.insert(body.end, "}");
    }
}

impl<'a> Visit<'a> for Finder<'_> {
    fn visit_function(&mut self, it: &Function<'a>, flags: ScopeFlags) {
        let own = Suspending {
            is_async_generator: it.r#async && it.generator,
            ..Suspending::default()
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

    /// Resumes in the scope of its caller. In an async generator that of the caller is what holds
    /// from there on, and `yield*` awaits what it delegates to.
    fn visit_yield_expression(&mut self, it: &YieldExpression<'a>) {
        if !self.function.is_async_generator {
            walk::walk_yield_expression(self, it);
            return;
        }

        if it.delegate {
            self.open_suspension(it.span);
            walk::walk_yield_expression(self, it);
            self.close_suspension(it.span);
            return;
        }

        self.suspension();
        if self.function.kept.is_empty() {
            walk::walk_yield_expression(self, it);
            return;
        }

        // Of the arguments, the first two are the function's: no scopes, then the value
        self.edits
            .insert(it.span.start, format!("{}([],", self.hooks.resume));
        walk::walk_yield_expression(self, it);
        let pause = self.hooks.pause;
        for kept in &self.function.kept {
            self.edits.insert(it.span.end, format!(",{kept}={pause}()"));
        }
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

    /// A block's resources, each with a guard after it for a rejection in the rest of the block. An
    /// `await using` next to it has one ahead of it already.
    fn visit_statements(&mut self, it: &ArenaVec<'a, Statement<'a>>) {
        let outside = self.function.kept.len();
        let mut guards = Vec::new();
        for (i, statement) in it.iter().enumerate() {
            self.visit_statement(statement);
            let next = it.get(i.saturating_add(1)).and_then(resources_of);
            let is_guarded = next.is_some_and(|declared| declared.kind.is_await_using());
            if let Some(declared) = resources_of(statement).filter(|_| !is_guarded) {
                let end = declared.span.end;
                // Inside the declaration, where no other statement starts
                guards.push(self.await_guard(end, end.saturating_sub(1)));
            }
        }
        for guard in &guards {
            self.settle_guard(guard);
        }
        self.function.kept.truncate(outside);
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
            self.function.kept.push(guard_at(start));
        }
        walk::walk_declaration(self, it);
    }

    /// Each further resource that is disposed of or made by awaiting gets a declaration of its own,
    /// for a guard before it: the resource ahead of it is disposed of after it.
    fn visit_variable_declaration(&mut self, it: &VariableDeclaration<'a>) {
        let mut ahead: Option<Span> = None;
        for declarator in &it.declarations {
            let start = declarator.span.start;
            let before = self.function.count;
            let split = ahead.filter(|_| it.kind.is_using()).map(|ahead| {
                self.function.kept.push(guard_at(start));
                let comma = self.text(ahead.end, start).to_owned();
                (self.edits.replace(ahead.end, start, comma), ahead.end)
            });
            self.visit_variable_declarator(declarator);
            ahead = Some(declarator.span);
            let Some((slot, end)) = split else {
                continue;
            };
            let is_awaiting = it.kind.is_await_using() || self.function.count > before;
            if !is_awaiting {
                self.function.kept.pop();
                continue;
            }

            let line_breaks = self.line_breaks(end, start);
            let guard = self.hooks.guard(start);
            self.edits
                .fill(slot, format!(";{line_breaks}{guard}{} ", it.kind.as_str()));
        }
    }

    fn visit_try_statement(&mut self, it: &TryStatement<'a>) {
        let scopes = kept_at(it.span.start);
        let restore = self.hooks.restore(&scopes);
        let before = self.function.count;
        let opening = self.edits.reserve(it.span.start);
        self.function.kept.push(scopes.clone());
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
        self.function.kept.pop();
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
        let kind = match &it.left {
            ForStatementLeft::VariableDeclaration(declared) => Some(declared.kind),
            _ => None,
        };
        let is_awaited = it.r#await || kind.is_some_and(VariableDeclarationKind::is_await_using);
        if !is_awaited {
            self.visit_for_statement_left(&it.left);
            self.visit_expression(&it.right);
            if kind.is_some_and(VariableDeclarationKind::is_using) {
                self.loop_body(it, "");
            } else {
                self.visit_statement(&it.body);
            }
            return;
        }

        self.suspension();
        let start = labels.start.unwrap_or(it.span.start);
        let scopes = kept_at(start);
        let restore = self.hooks.restore(&scopes);
        self.edits
            .insert(start, format!("{}try{{", self.hooks.keep(&scopes)));
        self.function.kept.push(scopes);
        self.visit_for_statement_left(&it.left);
        self.visit_expression(&it.right);
        self.loop_body(it, &restore);
        self.function.kept.pop();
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
