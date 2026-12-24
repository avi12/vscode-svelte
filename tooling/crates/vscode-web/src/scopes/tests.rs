use super::*;

const HOOKS: Hooks<'static> = Hooks {
    pause: "P",
    resume: "R",
};

/// The rewritten code, with the names of the kept scopes shortened to `s` and their position.
fn rewrite(code: &str) -> String {
    let rewritten = keep_scope_over_awaits(code, HOOKS).expect("parses");
    assert_eq!(
        rewritten.lines().count(),
        code.lines().count(),
        "a line moved"
    );
    rewritten.replace(KEPT_SCOPES, "s")
}

#[test]
fn wraps_an_await() {
    assert_eq!(
        rewrite("await (await wait());\nreturn 1;"),
        "R(P(),await (R(P(),await wait())));\nreturn 1;"
    );
}

#[test]
fn leaves_a_generator_the_scope_of_its_caller() {
    let plain = "function* values() { using a = f(); try { yield 1; } catch { yield* b; } }";
    assert_eq!(rewrite(plain), plain);
    let awaited = "async function* values() { yield 1; }";
    assert_eq!(rewrite(awaited), awaited);
    assert_eq!(
        rewrite("async function* values() { yield* a; }"),
        "async function* values() { R(P(),yield* a); }"
    );
}

#[test]
fn renews_what_is_kept_at_a_yield() {
    assert_eq!(
        rewrite("async function* g() { using a = f(); try { yield 1; } finally { b(); } }"),
        "async function* g() { using a = f();;using s45={kept:P(),[Symbol.dispose](){R(this.kept);}}; \
         {let s47=P();try { R([],yield 1,s45.kept=P(),s47=P()); } finally {R(s47); b(); }} }"
    );
}

#[test]
fn keeps_scopes_around_a_labelled_for_await() {
    assert_eq!(
        rewrite("outer: for await (const v of vs) f(v);\nfor await (const v of vs) { g(await v); }\nreturn 1;"),
        "{let s10=P();try{outer: for await (const v of vs) {R(s10);f(v);}}finally{R(s10);}}\n\
         {let s49=P();try{for await (const v of vs) {R(s49);{ g(R(P(),await v)); }}}finally{R(s49);}}\n\
         return 1;"
    );
}

#[test]
fn takes_a_suspension_as_the_whole_body_of_a_for_await() {
    assert_eq!(
        rewrite("for await (const v of vs) await f(v);"),
        "{let s10=P();try{for await (const v of vs) {R(s10);R(P(),await f(v));}}finally{R(s10);}}"
    );
    assert_eq!(
        rewrite("async function* g() { for await (const v of vs) yield v }"),
        "async function* g() { {let s32=P();try{for await (const v of vs) {R(s32);R([],yield v,s32=P())}}\
         finally{R(s32);}} }"
    );
}

#[test]
fn nests_a_bare_for_await_in_another() {
    assert_eq!(
        rewrite("for await (const a of b) for await (const c of a) await c;"),
        "{let s10=P();try{for await (const a of b) {R(s10);\
         {let s35=P();try{for await (const c of a) {R(s35);R(P(),await c);}}finally{R(s35);}}\
         }}finally{R(s10);}}"
    );
}

#[test]
fn keeps_an_else_with_its_if() {
    assert_eq!(
        rewrite("if (a) for await (const v of vs) f(v); else g();"),
        "if (a) {let s17=P();try{for await (const v of vs) {R(s17);f(v);}}finally{R(s17);}} else g();"
    );
    assert_eq!(
        rewrite("if (a) try { await b; } catch {} else g();"),
        "if (a) {let s17=P();try { R(P(),await b); } catch {R(s17);}} else g();"
    );
}

#[test]
fn puts_scopes_back_in_catch_and_finally() {
    assert_eq!(
        rewrite("try { await a; } catch (error) { b(error); } finally { c(); }"),
        "{let s10=P();try { R(P(),await a); } catch (error) {R(s10); b(error); } finally {R(s10); c(); }}"
    );
    assert_eq!(
        rewrite("try { a(); } catch { await b; } finally { c(); }"),
        "{let s10=P();try { a(); } catch { R(P(),await b); } finally {R(s10); c(); }}"
    );
    assert_eq!(
        rewrite("try{await a}finally{}try{await b}finally{}"),
        "{let s10=P();try{R(P(),await a)}finally{R(s10);}}\
         {let s31=P();try{R(P(),await b)}finally{R(s31);}}"
    );
}

#[test]
fn counts_only_the_suspensions_of_the_function_a_try_is_in() {
    let code = "try { f(async () => { await a; }); g(async function () { await b; }); } catch {}";
    assert_eq!(
        rewrite(code),
        "try { f(async () => { R(P(),await a); }); g(async function () { R(P(),await b); }); } catch {}"
    );
    let finalized = "try { a(); } finally { await b; }";
    assert_eq!(
        rewrite(finalized),
        "try { a(); } finally { R(P(),await b); }"
    );
}

#[test]
fn takes_the_return_of_an_async_generator_as_a_suspension() {
    assert_eq!(
        rewrite("async function* g() { try { return a; } finally { b(); } }"),
        "async function* g() { {let s32=P();try { return a; } finally {R(s32); b(); }} }"
    );
    let plain = "async function g() { try { return a; } finally { b(); } }";
    assert_eq!(rewrite(plain), plain);
}

#[test]
fn declares_a_guard_after_a_resource_whose_block_may_reject() {
    assert_eq!(
        rewrite(
            "{ using a = f(), b = g(), c = await h(); using d = f()\n await i; } using e = f();"
        ),
        "{ using a = f(), b = g();using s36={kept:P(),[Symbol.dispose](){R(this.kept);}};\
         using c = R(P(),await h());\
         ;using s49={kept:P(),[Symbol.dispose](){R(this.kept);}}; \
         using d = f();using s63={kept:P(),[Symbol.dispose](){R(this.kept);}};\n \
         R(P(),await i); } using e = f();"
    );
    assert_eq!(
        rewrite("for (using a of b) await c; for (using a of b) c;"),
        "for (using a of b) {;using s28={kept:P(),[Symbol.dispose](){R(this.kept);}};\
         R(P(),await c);} for (using a of b) {c;}"
    );
}

#[test]
fn declares_a_guard_before_each_await_using() {
    assert_eq!(
        rewrite("{ await using a = f(); await using b = await g(); }"),
        "{ using s12={kept:P(),[Symbol.dispose](){R(this.kept);}};await using a = f(); \
         using s33={kept:P(),[Symbol.dispose](){R(this.kept);}};await using b = R(P(),await g()); }"
    );
}

#[test]
fn declares_a_guard_before_each_resource_of_one_await_using() {
    assert_eq!(
        rewrite("await using a = (f()),\n  b = g();"),
        "using s10={kept:P(),[Symbol.dispose](){R(this.kept);}};await using a = (f());\n\
         using s35={kept:P(),[Symbol.dispose](){R(this.kept);}};await using b = g();"
    );
    let plain = "using a = f(), b = g(); const c = 1, d = 2;";
    assert_eq!(rewrite(plain), plain);
}

#[test]
fn keeps_scopes_around_a_for_await_using() {
    assert_eq!(
        rewrite("for (await using a of b) f(a);"),
        "{let s10=P();try{for (await using a of b) {R(s10);f(a);}}finally{R(s10);}}"
    );
}

#[test]
fn hoists_the_resources_of_a_classic_for() {
    assert_eq!(
        rewrite("for (using a = f(), b = g(); b.v < 2; b.v++) h(b);"),
        "{using a = f(), b = g();for (; b.v < 2; b.v++) h(b);}"
    );
    assert_eq!(
        rewrite("one: two:\nfor (await using a = await f();;) { continue one; }"),
        "{\nusing s10={kept:P(),[Symbol.dispose](){R(this.kept);}};await using a = R(P(),await f());\
         one:two:for (;;) { continue one; }}"
    );
}

#[test]
fn leaves_code_without_suspensions() {
    let code = "outer: for (let i = 0; i < 2; i++) { try { f(); } catch {} finally {} }\n\
                for (const a of b) f(a); using c = d; return 1 + 2;";
    assert_eq!(rewrite(code), code);
}

#[test]
fn reports_a_syntax_error() {
    assert!(keep_scope_over_awaits("const = ;", HOOKS).is_err());
}
