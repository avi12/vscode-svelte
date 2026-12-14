import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";

import type * as features from "#runtime/entrypoints/css-properties-features.ts";

const load = createRequire(import.meta.url);
const { registerVarCompletion, registerVarDiagnostics }: typeof features = load(
  "#runtime/entrypoints/css-properties-features.ts"
);

const TOKENS = [
  {
    name: "--radius",
    syntax: "<length>",
    light: "4px"
  },
  {
    name: "--accent",
    syntax: "<color>",
    light: "#005fb8"
  },
  {
    name: "--anything",
    syntax: "*"
  }
];

interface Row {
  label: string;
  sortText?: string;
}

/** Asks the completion provider for the rows at the end of `text`, written in the file `a.css`. */
function rowsAt(text: string) {
  let provide: ((document: unknown, position: unknown) => Row[] | undefined) | undefined;
  const vscode = Object.assign(JSON.parse("{}"), {
    Range: class {},
    Position: class {},
    MarkdownString: class {},
    CompletionItemKind: {
      Variable: 5
    },
    CompletionItem: class {
      sortText = "";
      label: string;
      constructor(label: string) {
        this.label = label;
      }
    },
    languages: {
      registerCompletionItemProvider(_selector: unknown, provider: { provideCompletionItems: typeof provide }) {
        provide = provider.provideCompletionItems;
        return { dispose() {} };
      }
    }
  });
  registerVarCompletion({
    vscode,
    selector: "*",
    properties: () => TOKENS
  });
  const document = {
    fileName: "a.css",
    getText: () => text,
    offsetAt: () => text.length
  };
  return provide?.(document, {
    line: 0,
    character: text.length
  });
}

describe("the var() features", () => {
  it("offers what the property takes, those that fit first, and drops what it cannot take", () => {
    const rows = rowsAt("a { border-radius: var(--");
    assert.deepEqual(
      rows?.map(row => [row.label, row.sortText]),
      [
        ["--radius", "0--radius"],
        ["--anything", "1--anything"]
      ]
    );
  });

  it("offers nothing outside a var()", () => {
    assert.equal(rowsAt("a { border-radius: "), undefined);
  });

  it("registers its diagnostics for the open documents", () => {
    let isSet = false;
    const vscode = Object.assign(JSON.parse("{}"), {
      Disposable: {
        from: () => ({ dispose() {} })
      },
      languages: {
        createDiagnosticCollection: () => ({
          set: () => (isSet = true),
          delete() {},
          dispose() {}
        }),
        match: () => 1
      },
      workspace: {
        textDocuments: [
          {
            uri: "u",
            fileName: "a.css",
            getText: () => "a { border-radius: var(--accent) }"
          }
        ],
        onDidOpenTextDocument: () => ({ dispose() {} }),
        onDidChangeTextDocument: () => ({ dispose() {} }),
        onDidCloseTextDocument: () => ({ dispose() {} })
      },
      Diagnostic: class {},
      Range: class {},
      DiagnosticSeverity: {
        Warning: 1
      }
    });
    Object.assign(vscode.workspace.textDocuments[0], { positionAt: (offset: number) => offset });
    registerVarDiagnostics({
      vscode,
      selector: "*",
      properties: () => TOKENS
    });
    assert.equal(isSet, true);
  });
});
