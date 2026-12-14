import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { setImmediate } from "node:timers/promises";

import { defineSymbolDocs, SymbolKind } from "#entrypoint/registrations/symbol-docs.ts";
import type { SymbolDoc } from "#entrypoint/registrations/symbol-docs.ts";
import type * as registrations from "#runtime/entrypoints/registrations.ts";

const load = createRequire(import.meta.url);
const { register }: typeof registrations = load("#runtime/entrypoints/registrations.ts");

const SYMBOLS: SymbolDoc[] = [
  {
    kind: SymbolKind.CSS_PROPERTY,
    name: "-x-based-on",
    syntax: "<key>",
    description: "The style this rule is based on.",
    url: "https://x.dev/based-on",
    label: "Reference",
    values: [
      {
        name: "BodyStyle",
        description: "Body text.",
        url: "https://x.dev/body"
      }
    ]
  },
  {
    kind: SymbolKind.MARKUP_TAG,
    name: "Button",
    description: "A button."
  },
  {
    kind: SymbolKind.MARKUP_ATTRIBUTE,
    name: "variant",
    owner: "Button",
    description: "How it looks."
  },
  {
    kind: SymbolKind.SCRIPT_MEMBER,
    name: "Save",
    parent: "Glyph",
    description: "The save icon."
  }
];
const SVELTE = `<script>\n  const a = Glyph.Save;\n</script>\n<Button variant="x" />\n<style>\n  a { -x-based-on: BodyStyle }\n</style>`;

class Doc {
  fileName: string;
  text: string;
  languageId: string;
  version = 1;
  uri = { toString: () => "file:///a" };
  constructor(text: string, extension: string) {
    this.text = text;
    this.languageId = extension;
    this.fileName = `a.${extension}`;
  }

  getText() {
    return this.text;
  }

  offsetAt(position: number) {
    return position;
  }

  positionAt(offset: number) {
    return offset;
  }
}

interface Row {
  label?: string;
  documentation?: unknown;
}
type Provide = (...parts: unknown[]) => Promise<Row[]>;
type Resolve = (...parts: unknown[]) => Promise<Row>;
interface Middleware {
  provideCompletionItem?: Provide;
  resolveCompletionItem?: Resolve;
}

type Rows = (document: Doc, position: number, context?: unknown, token?: unknown) => Promise<Row[] | undefined>;

function fakeVscode() {
  const disposable = { dispose() {} };
  const hovers: ((document: Doc, position: number) => Promise<unknown>)[] = [];
  const rows: Rows[] = [];
  const middleware: Middleware = {};
  const builtin: string[] = [];
  const vscode = Object.assign(JSON.parse("{}"), {
    MarkdownString: class {
      value: string;
      constructor(value: string) {
        this.value = value;
      }
    },
    Hover: class {
      contents: unknown;
      range: unknown;
      constructor(contents: unknown, range: unknown) {
        this.contents = contents;
        this.range = range;
      }
    },
    Range: class {
      start: number;
      end: number;
      constructor(start: number, end: number) {
        this.start = start;
        this.end = end;
      }
    },
    CompletionItem: class {
      documentation: unknown;
      label: string;
      kind: number;
      constructor(label: string, kind: number) {
        this.label = label;
        this.kind = kind;
      }
    },
    CompletionItemKind: {
      Property: 1,
      Variable: 2,
      Value: 3,
      Class: 4,
      Keyword: 5,
      Snippet: 6,
      EnumMember: 7,
      Text: 0
    },
    commands: {
      executeCommand: async () => ({ items: builtin.map(label => ({ label })) })
    },
    languages: {
      match: () => 1,
      registerHoverProvider(_selector: unknown, provider: { provideHover: (typeof hovers)[number] }) {
        hovers.push(provider.provideHover);
        return disposable;
      },
      registerCompletionItemProvider(_selector: unknown, provider: { provideCompletionItems: (typeof rows)[number] }) {
        rows.push(provider.provideCompletionItems);
        return disposable;
      }
    },
    extensions: {
      getExtension: () => ({
        isActive: true,
        exports: {
          getLanguageServer: () => ({ middleware })
        }
      })
    }
  });
  return {
    vscode,
    hovers,
    rows,
    builtin,
    middleware
  };
}

interface RegisteredOptions {
  complete?: (typeof SymbolKind)[keyof typeof SymbolKind][];
  cssKeywords?: boolean;
}

async function registered(options: RegisteredOptions = {}) {
  const fake = fakeVscode();
  const disposable = register({
    vscode: fake.vscode,
    definition: defineSymbolDocs({
      languages: ["svelte", "css"],
      symbols: SYMBOLS,
      ...options
    }),
    context: JSON.parse("{}")
  });
  await setImmediate();
  return {
    ...fake,
    disposable
  };
}

function markdownOf(hover: unknown) {
  return JSON.stringify(hover);
}

describe("symbol docs", () => {
  it("documents the CSS keywords of intellij-svelte's data unless it is turned off", async () => {
    const css = "a { color: rebeccapurple; }";
    const doc = new Doc(css, "css");
    const on = await registered();
    assert.match(markdownOf(await on.hovers[0]?.(doc, css.indexOf("rebecca") + 2)), /#663399/);
    const off = await registered({ cssKeywords: false });
    assert.equal(await off.hovers[0]?.(doc, css.indexOf("rebecca") + 2), undefined);
  });

  it("documents a tag, an attribute, a member and a CSS property on hover", async () => {
    const { hovers } = await registered();
    const [hover] = hovers;
    const doc = new Doc(SVELTE, "svelte");
    function where(needle: string) {
      return doc.text.indexOf(needle) + 1;
    }

    assert.match(markdownOf(await hover?.(doc, where("<Button"))), /A button\./);
    assert.match(markdownOf(await hover?.(doc, where("variant"))), /How it looks\./);
    assert.match(markdownOf(await hover?.(doc, where("Save"))), /The save icon\./);
    assert.match(markdownOf(await hover?.(doc, where("-x-based-on"))), /\[Reference\]\(https:\/\/x\.dev\/based-on\)/);
  });

  it("documents a value from its property, with the value's own link", async () => {
    const { hovers } = await registered();
    const doc = new Doc(SVELTE, "svelte");
    const text = markdownOf(await hovers[0]?.(doc, doc.text.indexOf("BodyStyle") + 2));
    assert.match(text, /Body text\./);
    assert.match(text, /https:\/\/x\.dev\/body/);
  });

  it("answers nothing where no symbol is documented", async () => {
    const { hovers } = await registered();
    assert.equal(await hovers[0]?.(new Doc(SVELTE, "svelte"), 2), undefined);
  });

  it("offers rows only for the kinds asked for", async () => {
    const { rows } = await registered({ complete: [SymbolKind.SCRIPT_MEMBER] });
    const doc = new Doc(SVELTE, "svelte");
    const list = (await rows[0]?.(doc, doc.text.indexOf("Save"))) ?? [];
    assert.deepEqual(
      list.map(({ label }) => label),
      ["Save"]
    );
    assert.match(markdownOf(list[0]?.documentation), /The save icon\./);
    assert.equal(await rows[0]?.(doc, doc.text.indexOf("<Button") + 1), undefined);
  });

  it("lists in a stylesheet only the values the built-in service does not, and in a component all of them", async () => {
    const { rows, builtin } = await registered({ complete: [SymbolKind.CSS_VALUE] });
    const css = new Doc("a { -x-based-on: B }", "css");
    const token = { isCancellationRequested: false };
    async function names(doc: Doc) {
      const list = (await rows[0]?.(doc, doc.text.indexOf("B") + 1, {}, token)) ?? [];
      return list.map(({ label }) => label);
    }

    assert.deepEqual(await names(css), ["BodyStyle"]);
    builtin.push("BodyStyle");
    css.version += 1;
    assert.deepEqual(await names(css), []);
    const svelte = new Doc(
      `<style>
  a { -x-based-on: B }
</style>`,
      "svelte"
    );
    assert.deepEqual(await names(svelte), ["BodyStyle"]);
  });

  it("draws a listed CSS value of a property that has pictures, a prefixed spelling with its twin's drawing", async () => {
    const fake = fakeVscode();
    register({
      vscode: fake.vscode,
      definition: defineSymbolDocs({
        languages: ["css"],
        symbols: [
          {
            kind: SymbolKind.CSS_VALUE,
            parent: "cursor",
            name: "-webkit-grab",
            description: "Grabbing."
          },
          {
            kind: SymbolKind.CSS_VALUE,
            parent: "cursor",
            name: "-winui-none",
            description: "No picture."
          }
        ]
      }),
      context: JSON.parse("{}")
    });
    await setImmediate();
    const doc = new Doc("a { cursor: -webkit-grab }", "css");
    const text = markdownOf(await fake.hovers[0]?.(doc, doc.text.indexOf("-webkit-grab") + 2));
    assert.match(text, /!\[-webkit-grab\]\(data:image\/svg\+xml;base64,/);
    const plain = new Doc("a { cursor: -winui-none }", "css");
    assert.doesNotMatch(markdownOf(await fake.hovers[0]?.(plain, plain.text.indexOf("-winui") + 2)), /data:image/);
  });

  it("registers no row provider unless kinds are asked for", async () => {
    assert.equal((await registered()).rows.length, 0);
  });

  it("documents a language server row once, and again after it resolves", async () => {
    const { middleware } = await registered();
    const { provideCompletionItem: provide } = middleware;
    assert.ok(provide);
    const { resolveCompletionItem: resolve } = middleware;
    assert.ok(resolve);
    const doc = new Doc(SVELTE, "svelte");
    const item: Row = { label: "Save" };
    function next() {
      return [item];
    }
    const position = doc.text.indexOf("Save") + 4;
    const [row] = await provide(doc, position, {}, {}, next);
    assert.match(markdownOf(row?.documentation), /The save icon\./);
    const resolved = await resolve(item, {}, () => Object.assign(item, { documentation: "From the server." }));
    const written = JSON.stringify(resolved.documentation);
    assert.match(written, /From the server\./);
    assert.equal(written.match(/The save icon\./g)?.length, 1);
    await resolve(item, {}, () => item);
    assert.equal(JSON.stringify(item.documentation).match(/The save icon\./g)?.length, 1);
  });

  it("drops the server's row of a name this registration offers as a row, and keeps the others", async () => {
    const { middleware } = await registered({ complete: [SymbolKind.SCRIPT_MEMBER] });
    const { provideCompletionItem: provide } = middleware;
    assert.ok(provide);
    const doc = new Doc(SVELTE, "svelte");
    const rows = await provide(doc, doc.text.indexOf("Save") + 4, {}, {}, () => [
      { label: "Save" },
      { label: "Other" }
    ]);
    assert.deepEqual(
      rows.map((row: Row) => row.label),
      ["Other"]
    );
  });

  it("keeps the server's row when the kind is not offered here", async () => {
    const { middleware } = await registered();
    const { provideCompletionItem: provide } = middleware;
    assert.ok(provide);
    const doc = new Doc(SVELTE, "svelte");
    const rows = await provide(doc, doc.text.indexOf("Save") + 4, {}, {}, () => [{ label: "Save" }]);
    assert.equal(rows.length, 1);
  });

  it("stops enriching rows once the entrypoint is disposed", async () => {
    const { middleware, disposable } = await registered();
    disposable.dispose();
    const { provideCompletionItem: provide } = middleware;
    assert.ok(provide);
    const doc = new Doc(SVELTE, "svelte");
    const [row] = await provide(doc, doc.text.indexOf("Save") + 4, {}, {}, () => [{ label: "Save" }]);
    assert.equal(row?.documentation, undefined);
  });

  it("documents nothing in a document `when` turns away", async () => {
    const fake = fakeVscode();
    register({
      vscode: fake.vscode,
      definition: defineSymbolDocs({
        languages: ["svelte"],
        symbols: SYMBOLS,
        when: () => Promise.resolve(false)
      }),
      context: JSON.parse("{}")
    });
    await setImmediate();
    const doc = new Doc(SVELTE, "svelte");
    assert.equal(await fake.hovers[0]?.(doc, doc.text.indexOf("<Button") + 1), undefined);
    const { provideCompletionItem: provide } = fake.middleware;
    assert.ok(provide);
    const [row] = await provide(doc, doc.text.indexOf("Save") + 4, {}, {}, () => [{ label: "Save" }]);
    assert.equal(row?.documentation, undefined);
  });

  it("shows a link once in a popup", async () => {
    const fake = fakeVscode();
    register({
      vscode: fake.vscode,
      definition: defineSymbolDocs({
        languages: ["svelte"],
        symbols: [
          {
            kind: SymbolKind.CSS_PROPERTY,
            name: "-x-y",
            description: "Y.",
            url: "https://x.dev/y",
            values: [
              {
                name: "a",
                url: "https://x.dev/y"
              }
            ]
          }
        ]
      }),
      context: JSON.parse("{}")
    });
    const doc = new Doc(`<style>${"\n"}  a { -x-y: a }${"\n"}</style>`, "svelte");
    const shown = JSON.stringify(await fake.hovers[0]?.(doc, doc.text.indexOf(": a") + 3));
    assert.equal(shown.match(/https:\/\/x\.dev\/y/g)?.length, 1);
  });
});
