import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";

import { defineCssProperties } from "#entrypoint/registrations/css-properties.ts";
import type { CssPropertiesRegistration } from "#entrypoint/registrations/css-properties.ts";
import type * as registrations from "#runtime/entrypoints/registrations.ts";

const load = createRequire(import.meta.url);
const { register }: typeof registrations = load("#runtime/entrypoints/registrations.ts");

interface Hint {
  [field: string]: unknown;
}

interface Provider {
  provideInlayHints(document: unknown, range: unknown): Hint[];
  onDidChangeInlayHints(listener: () => void): { dispose(): void };
}

/** Runs the provider on `text`, with the setting `isOn` and `properties` as the extension lists them. */
function hintsFor({
  text,
  isOn = true,
  properties
}: {
  text: string;
  isOn?: boolean;
  properties: CssPropertiesRegistration["properties"];
}) {
  const providers: Provider[] = [];
  const configurationListeners: (() => void)[] = [];
  const vscode = Object.assign(JSON.parse("{}"), {
    EventEmitter: class {
      listeners: (() => void)[] = [];
      event = (listener: () => void) => {
        this.listeners.push(listener);
        return { dispose() {} };
      };

      fire() {
        for (const listener of this.listeners) {
          listener();
        }
      }

      dispose() {}
    },
    Disposable: {
      from: (...parts: unknown[]) => ({ dispose: () => parts.length })
    },
    // The provider sets `paddingRight` and `tooltip` on it, as VS Code's own class lets it
    InlayHint: class {
      [field: string]: unknown;
      constructor(position: { character: number }, label: string) {
        this["offset"] = position.character;
        this["label"] = label;
        this["paddingRight"] = false;
      }
    },
    window: {
      visibleTextEditors: [],
      onDidChangeVisibleTextEditors: () => ({ dispose() {} })
    },
    workspace: {
      textDocuments: [],
      onDidOpenTextDocument: () => ({ dispose() {} }),
      onDidChangeTextDocument: () => ({ dispose() {} }),
      onDidCloseTextDocument: () => ({ dispose() {} }),
      onDidChangeConfiguration(listener: () => void) {
        configurationListeners.push(listener);
        return { dispose() {} };
      }
    },
    languages: {
      registerCompletionItemProvider: () => ({ dispose() {} }),
      registerHoverProvider: () => ({ dispose() {} }),
      createDiagnosticCollection: () => ({ dispose() {} }),
      registerInlayHintsProvider(selector: unknown, provider: Provider) {
        assert.ok(Array.isArray(selector));
        providers.push(provider);
        return { dispose() {} };
      }
    }
  });
  register({
    vscode,
    definition: defineCssProperties({
      properties,
      hasValueHints: () => isOn
    }),
    context: JSON.parse("{}")
  });
  const document = {
    fileName: "a.css",
    getText: () => text,
    positionAt: (offset: number) => ({ character: offset })
  };
  const range = {
    contains: () => true
  };
  return {
    hints: providers[0]?.provideInlayHints(document, range) ?? [],
    configurationListeners,
    provider: providers[0]
  };
}

const TOKENS = [
  {
    name: "--corner-radius",
    syntax: "<length>",
    light: "4px"
  },
  {
    name: "--accent",
    syntax: "<color>",
    light: "#005fb8"
  },
  {
    name: "--opacity",
    syntax: "<number>",
    light: "1",
    dark: "0.8"
  }
];

describe("the css properties entrypoint", () => {
  it("puts a property's value before the var() that reads it, and says the whole declaration in the tooltip", () => {
    const text = "a { border-radius: var(--corner-radius); opacity: var(--opacity) }";
    const { hints } = hintsFor({
      text,
      properties: TOKENS
    });
    assert.deepEqual(
      hints.map(hint => ({
        offset: hint["offset"],
        label: hint["label"],
        paddingRight: hint["paddingRight"],
        tooltip: hint["tooltip"]
      })),
      [
        {
          offset: text.indexOf("var(--corner-radius"),
          label: "4px",
          paddingRight: true,
          tooltip: "--corner-radius: 4px"
        },
        {
          offset: text.indexOf("var(--opacity"),
          label: "1 | 0.8",
          paddingRight: true,
          tooltip: "--opacity: 1 | 0.8"
        }
      ]
    );
  });

  it("leaves a colour to its swatch and a name nobody defined alone", () => {
    const { hints } = hintsFor({
      text: "a { color: var(--accent); width: var(--unknown) }",
      properties: TOKENS
    });
    assert.deepEqual(hints, []);
  });

  it("shows nothing while the setting is off, and asks again when a setting changes", () => {
    const { hints, configurationListeners, provider } = hintsFor({
      text: "a { border-radius: var(--corner-radius) }",
      isOn: false,
      properties: TOKENS
    });
    assert.deepEqual(hints, []);
    let asked = 0;
    provider?.onDidChangeInlayHints(() => asked++);
    for (const listener of configurationListeners) {
      listener();
    }

    assert.equal(asked, 1);
  });

  it("asks a function for the properties each time", () => {
    const { hints } = hintsFor({
      text: "a { border-radius: var(--corner-radius) }",
      properties: () => TOKENS
    });
    assert.equal(hints.length, 1);
  });
});
