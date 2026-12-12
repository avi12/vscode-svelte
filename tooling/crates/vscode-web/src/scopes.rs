//! Where a host module suspends (`await`, `yield`, `for await`), rewritten for the web runner, which
//! carries the scope of the suspending code over it.

use oxc_allocator::Allocator;
use oxc_ast::ast::{AwaitExpression, ForOfStatement, LabeledStatement, Statement, YieldExpression};
use oxc_ast_visit::{walk, Visit};
use oxc_parser::Parser;
use oxc_span::{GetSpan, SourceType, Span};

/// The words around which the parser is run for a function's body, which a top-level `return` or
/// `await` is part of.
const WRAP_START: &str = "async()=>{";
const WRAP_END: &str = "\n}";
/// What names the scopes kept for one `for await` loop, followed by its position.
const LOOP_SCOPES: &str = "__vscode_svelte_scopes_";

/// The names of the two functions the rewritten code calls, which the web runner provides.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Hooks<'h> {
    /// Takes the scopes at a suspension.
    pub(crate) pause: &'h str,
    /// Puts them back at the resumption.
    pub(crate) resume: &'h str,
}

/// Why a module could not be rewritten.
#[derive(Debug, thiserror::Error)]
pub(crate) enum Error {
    /// The parser found nothing it can read.
    #[error("{0}")]
    Syntax(String),
}

struct Insertion {
    offset: usize,
    text: String,
}

struct Finder<'h> {
    hooks: Hooks<'h>,
    found: Vec<Insertion>,
    /// The outermost label whose statement the next loop or label visited is the body of.
    labelled: Option<Span>,
}

impl Finder<'_> {
    fn insert(&mut self, offset: u32, text: String) {
        self.found.push(Insertion {
            offset: usize::try_from(offset).unwrap_or(usize::MAX),
            text,
        });
    }

    fn resume(&self, scopes: &str) -> String {
        format!("{}({scopes});", self.hooks.resume)
    }

    fn suspension(&mut self, span: Span) {
        self.insert(
            span.start,
            format!("{}({}(),", self.hooks.resume, self.hooks.pause),
        );
        self.insert(span.end, ")".to_owned());
    }
}

impl<'a> Visit<'a> for Finder<'_> {
    fn visit_await_expression(&mut self, it: &AwaitExpression<'a>) {
        self.labelled = None;
        self.suspension(it.span);
        walk::walk_await_expression(self, it);
    }

    fn visit_yield_expression(&mut self, it: &YieldExpression<'a>) {
        self.labelled = None;
        self.suspension(it.span);
        walk::walk_yield_expression(self, it);
    }

    /// The scopes are kept around the whole statement, labels included, and put back as each
    /// iteration and the end resume.
    fn visit_for_of_statement(&mut self, it: &ForOfStatement<'a>) {
        let outer = self.labelled.take().unwrap_or(it.span);
        if it.r#await {
            let scopes = format!("{LOOP_SCOPES}{}", outer.start);
            let body = it.body.span();
            self.insert(
                outer.start,
                format!("{{const {scopes}={}();", self.hooks.pause),
            );
            self.insert(body.start, format!("{{{}", self.resume(&scopes)));
            self.insert(body.end, "}".to_owned());
            self.insert(outer.end, format!(";{}}}", self.resume(&scopes)));
        }
        walk::walk_for_of_statement(self, it);
    }

    fn visit_labeled_statement(&mut self, it: &LabeledStatement<'a>) {
        let outer = self.labelled.take().unwrap_or(it.span);
        self.labelled = matches!(
            it.body,
            Statement::ForOfStatement(_) | Statement::LabeledStatement(_)
        )
        .then_some(outer);
        walk::walk_labeled_statement(self, it);
        self.labelled = None;
    }
}

/// `code`, the body of an async function, with each suspension wrapped; no line moves.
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
        found: Vec::new(),
        labelled: None,
    };
    finder.visit_program(&parsed.program);

    // From the end, so earlier positions hold; equal positions keep the order they were found in,
    // each inserted before the last, as the script this replaced did
    let mut found = finder.found;
    found.sort_by_key(|insertion| std::cmp::Reverse(insertion.offset));
    let mut rewritten = wrapped;
    for Insertion { offset, text } in found {
        rewritten.insert_str(offset, &text);
    }

    let end = rewritten.len().saturating_sub(WRAP_END.len());
    Ok(rewritten
        .get(WRAP_START.len()..end)
        .unwrap_or_default()
        .to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOOKS: Hooks<'static> = Hooks {
        pause: "__vscode_svelte_pause__",
        resume: "__vscode_svelte_resume__",
    };

    fn rewrite(code: &str) -> String {
        keep_scope_over_awaits(code, HOOKS).expect("parses")
    }

    #[test]
    fn wraps_an_await() {
        assert_eq!(
            rewrite("await (await wait());
return 1;"),
            "__vscode_svelte_resume__(__vscode_svelte_pause__(),await (__vscode_svelte_resume__(__vscode_svelte_pause__(),await wait())));
return 1;"
        );
    }

    #[test]
    fn wraps_a_yield() {
        assert_eq!(
            rewrite("function* values() { yield 1; }"),
            "function* values() { __vscode_svelte_resume__(__vscode_svelte_pause__(),yield 1); }"
        );
    }

    #[test]
    fn keeps_scopes_around_a_labelled_for_await() {
        assert_eq!(
            rewrite("outer: for await (const v of vs) f(v);
for await (const v of vs) { g(await v); }
return 1;"),
            "{const __vscode_svelte_scopes_10=__vscode_svelte_pause__();outer: for await (const v of vs) {__vscode_svelte_resume__(__vscode_svelte_scopes_10);f(v);;__vscode_svelte_resume__(__vscode_svelte_scopes_10);}}
{const __vscode_svelte_scopes_49=__vscode_svelte_pause__();for await (const v of vs) {__vscode_svelte_resume__(__vscode_svelte_scopes_49);{ g(__vscode_svelte_resume__(__vscode_svelte_pause__(),await v)); };__vscode_svelte_resume__(__vscode_svelte_scopes_49);}}
return 1;"
        );
    }

    #[test]
    fn leaves_code_without_suspensions() {
        assert_eq!(rewrite("return 1 + 2;"), "return 1 + 2;");
    }

    #[test]
    fn keeps_every_line_where_it_is() {
        let code = "const a = 1;
await a;

return a;";
        assert_eq!(rewrite(code).lines().count(), code.lines().count());
    }

    #[test]
    fn reports_a_syntax_error() {
        assert!(keep_scope_over_awaits("const = ;", HOOKS).is_err());
    }
}
