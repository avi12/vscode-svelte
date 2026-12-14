import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { defineSvelteCompletions } from "#entrypoint/registrations/svelte-completions.ts";
import type * as registrations from "#runtime/entrypoints/registrations.ts";

const load = createRequire(import.meta.url);
const { register }: typeof registrations = load("#runtime/entrypoints/registrations.ts");

test("a svelte completions entrypoint hooks the server's rows, and leaves when it is disposed", async () => {
  const middleware: {
    provideCompletionItem?: (...args: unknown[]) => Promise<unknown>;
  } = {};
  const vscode = Object.assign(JSON.parse("{}"), {
    extensions: {
      getExtension: () => ({
        isActive: true,
        exports: {
          getLanguageServer: () => ({ middleware })
        }
      })
    }
  });
  const registration = register({
    vscode,
    definition: defineSvelteCompletions({
      // The fake server lists strings; a real one lists CompletionItems
      provide: () => JSON.parse(`["hooked"]`)
    }),
    context: JSON.parse("{}")
  });
  await new Promise(resolve => setImmediate(resolve));
  function ask() {
    return middleware.provideCompletionItem?.({}, {}, {}, {}, async () => ["server"]);
  }

  assert.deepEqual(await ask(), ["hooked"]);
  await registration.dispose();
  assert.deepEqual(await ask(), ["server"]);
});
