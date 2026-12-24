//! Golden cases of the transpiler: the text each kind of module syntax compiles to.

use std::path::Path;

use crate::install::transpile::transpile;

const HEADER: &str =
    "\"use strict\";\nObject.defineProperty(exports, \"__esModule\", { value: true });\n";
const FOOTER: &str = "\n// @complete\n";
const INTEROP: &str =
    "const __interopDefault = (found) => (found && found.__esModule ? found.default : found);\n";

fn compile(source: &str) -> String {
    match transpile(source, Path::new("module.ts")) {
        Ok(compiled) => compiled,
        Err(failure) => panic!("{failure}"),
    }
}

fn failure(source: &str) -> String {
    match transpile(source, Path::new("module.ts")) {
        Ok(compiled) => panic!("compiled to {compiled}"),
        Err(found) => found.to_string(),
    }
}

#[test]
fn named_default_and_namespace_imports_are_requires() {
    let compiled = compile(
        "import { a, b as c } from \"./x.ts\";\nimport d from \"./y.ts\";\nimport * as e from \"node:fs\";\nimport \"./side.ts\";\nconsole.log(a, c, d, e);\n",
    );
    assert_eq!(
        compiled,
        format!(
            "{HEADER}{INTEROP}const {{ a: a, b: c }} = require(\"./x.cjs\");\nconst d = __interopDefault(require(\"./y.cjs\"));\nconst e = require(\"node:fs\");\nrequire(\"./side.cjs\");\nconsole.log(a, c, d, e);\n{FOOTER}"
        )
    );
}

#[test]
fn a_default_and_named_import_share_one_require() {
    let compiled = compile("import d, { a } from \"./x.ts\";\nconsole.log(d, a);\n");
    assert!(compiled.contains(
        "const __m0 = require(\"./x.cjs\"); const d = __interopDefault(__m0); const { a: a } = __m0;"
    ));
}

#[test]
fn type_only_imports_are_erased() {
    let compiled = compile(
        "import type { T } from \"./t.ts\";\nimport { type U, v } from \"./u.ts\";\nexport const w: T = v as unknown as T;\nexport type Z = U;\n",
    );
    assert!(!compiled.contains("t.cjs"));
    assert!(compiled.contains("const { v: v } = require(\"./u.cjs\");"));
    assert!(!compiled.contains("type"));
}

#[test]
fn exports_are_assigned_after_the_declaration_and_functions_at_the_top() {
    let compiled = compile(
        "export const a = 1, b = 2;\nexport function f(): number { return a; }\nexport class K {}\nexport { a as renamed };\n",
    );
    assert_eq!(
        compiled,
        format!(
            "{HEADER}exports.f = f;\nconst a = 1, b = 2;\nexports.a = a;\nexports.b = b;\nfunction f() {{\n\treturn a;\n}}\nclass K {{}}\nexports.K = K;\nexports.renamed = a;\n{FOOTER}"
        )
    );
}

#[test]
fn default_exports_of_every_kind() {
    assert!(compile("export default 5;\n").contains("exports.default = 5;"));
    assert!(compile("export default function () {}\n").contains("exports.default = function() {}"));
    let named = compile("export default function run() {}\n");
    assert!(named.starts_with(&format!("{HEADER}exports.default = run;\n")));
    assert!(compile("export default class A {}\n").contains("exports.default = A;"));
    assert!(compile("export default class {}\n").contains("exports.default = class {}"));
}

#[test]
fn re_exports() {
    let compiled = compile(
        "export { a, b as c, default as d } from \"./x.ts\";\nexport * from \"./y.ts\";\nexport * as ns from \"./z.ts\";\n",
    );
    assert!(compiled.contains(
        "const __m0 = require(\"./x.cjs\"); exports.a = __m0.a; exports.c = __m0.b; exports.d = __interopDefault(__m0);"
    ));
    assert!(compiled.contains("__exportStar(require(\"./y.cjs\"), exports);"));
    assert!(compiled.contains("exports.ns = require(\"./z.cjs\");"));
    assert!(compiled.contains("const __exportStar = "));
}

#[test]
fn a_dynamic_import_of_a_relative_ts_names_the_cjs() {
    let compiled = compile("export const load = () => import(\"./lazy.ts\");\nconst name = \"./x.ts\";\nexport const other = () => import(name);\n");
    assert!(compiled.contains("import(\"./lazy.cjs\")"));
    assert!(compiled.contains("import(name)"));
}

#[test]
fn what_is_not_an_import_is_untouched() {
    let compiled = compile("const text = \"./not-a-module.ts\";\nexport { text };\n");
    assert!(compiled.contains("const text = \"./not-a-module.ts\";"));
}

#[test]
fn top_level_await_is_rejected_where_it_is() {
    let message =
        failure("export const ok = async () => await 1;\nconst x = await fetch(\"a\");\n");
    assert_eq!(
        message,
        "module.ts:2:11: top-level await cannot be written as CommonJS; wrap it in an async function"
    );
    assert!(failure("for await (const x of y) {}\n").contains("module.ts:1:1"));
    assert!(
        failure("{\n  await using a = open();\n}\n").starts_with("module.ts:2:3: top-level await")
    );
    assert!(failure("for (await using a of []) {}\n").starts_with("module.ts:1:6: top-level await"));
    let inside = compile("export async function run() { await using a = open(); }\n");
    assert!(inside.contains("await using a = open();"));
}

#[test]
fn a_hashbang_is_dropped_since_the_header_takes_its_place() {
    let compiled = compile("#!/usr/bin/env node\nexport const a = 1;\n");
    assert_eq!(
        compiled,
        format!("{HEADER}const a = 1;\nexports.a = a;\n{FOOTER}")
    );
}

#[test]
fn import_meta_is_rejected() {
    let message = failure("\n  export const here = import.meta.url;\n");
    assert_eq!(
        message,
        "module.ts:2:23: import.meta does not exist in CommonJS; use __filename or __dirname"
    );
}

#[test]
fn a_syntax_error_says_where() {
    assert!(failure("export const = ;\n").starts_with("module.ts:1:"));
}

#[test]
fn the_same_text_always_compiles_to_the_same_module() {
    let source = "import { a } from \"./a.ts\";\nexport default function f(): void { a(); }\nexport const b = 1;\n";
    assert_eq!(compile(source), compile(source));
}
