import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { bundleOf } from "./bundle.ts";

const GENERATED_TYPES = /\/shared\/api\/generated\/types\//u;
const GENERATED = /\/shared\/api\/generated\//u;
const HOST_CODE = /\/(?:runtime|webview|web|chrome)\//u;

/** An export used alone: its bundle stays under `maxBytes` and holds none of the modules the `banned` pattern names. */
const BUDGETS = [
  {
    specifier: "vscode-svelte/vscode",
    name: "createApi",
    maxBytes: 42_000,
    banned: GENERATED_TYPES
  },
  {
    specifier: "vscode-svelte/vscode",
    name: "createScope",
    maxBytes: 9000,
    banned: GENERATED
  },
  {
    specifier: "vscode-svelte/webview",
    name: "showPage",
    maxBytes: 70_000,
    banned: GENERATED_TYPES
  },
  {
    specifier: "vscode-svelte/webview",
    name: "PAGES_OUT_FOLDER",
    maxBytes: 200,
    banned: GENERATED
  },
  {
    specifier: "vscode-svelte/inset",
    name: "InsetPlacement",
    maxBytes: 200,
    banned: GENERATED
  },
  {
    specifier: "vscode-svelte/web/parity",
    name: "ClipboardMode",
    maxBytes: 200,
    banned: GENERATED
  },
  {
    specifier: "vscode-svelte/page",
    name: "placeCanvas",
    maxBytes: 300,
    banned: GENERATED
  },
  {
    specifier: "vscode-svelte/guard",
    name: "createGuard",
    maxBytes: 400,
    banned: GENERATED
  },
  {
    specifier: "vscode-svelte/config",
    name: "defineConfig",
    maxBytes: 1500,
    banned: GENERATED
  },
  {
    specifier: "vscode-svelte/entrypoints",
    name: "defineCommand",
    maxBytes: 3500,
    banned: HOST_CODE
  },
  {
    specifier: "vscode-svelte/i18n",
    name: "i18n",
    maxBytes: 1000,
    banned: GENERATED
  }
];

describe("an export used alone", () => {
  for (const { specifier, name, maxBytes, banned } of BUDGETS) {
    it(`${name} of ${specifier} pulls in only what it needs`, async () => {
      const { bytes, modules } = await bundleOf({
        specifier,
        name
      });
      assert.deepEqual(
        modules.filter(module => banned.test(module)),
        [],
        "a module of an unrelated area is in the bundle"
      );
      assert.ok(bytes <= maxBytes, `${bytes} bytes is over the budget of ${maxBytes}`);
    });
  }
});
