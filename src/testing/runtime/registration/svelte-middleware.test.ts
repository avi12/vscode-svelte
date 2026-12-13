import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { joinSvelteMiddleware } from "#runtime/entrypoints/symbol-docs/svelte-middleware.ts";
import type { SvelteCompletions, SvelteHook } from "#runtime/entrypoints/symbol-docs/svelte-middleware.ts";

interface Middleware {
  provideCompletionItem?: (...args: unknown[]) => Promise<unknown>;
  resolveCompletionItem?: (...args: unknown[]) => Promise<unknown>;
}

function fakeVscode(middleware: Middleware) {
  return Object.assign(JSON.parse("{}"), {
    extensions: {
      getExtension: () => ({
        isActive: true,
        exports: {
          getLanguageServer: () => ({
            middleware
          })
        }
      })
    }
  });
}

function tagged({ result, tag }: { result: SvelteCompletions; tag: string }) {
  // The fake server lists strings; a real one lists CompletionItems
  const listed: unknown = result;
  return Array.isArray(listed) ? JSON.parse(JSON.stringify([...listed, tag])) : result;
}

const DOCUMENT = JSON.parse("{}");
const POSITION = JSON.parse("{}");

describe("the Svelte middleware", () => {
  it("is wrapped once, however many hooks join, and each hook leaves alone", async () => {
    const middleware: Middleware = {};
    const vscode = fakeVscode(middleware);
    const first: SvelteHook = {
      provide: ({ result }) =>
        tagged({
          result,
          tag: "first"
        })
    };
    const second: SvelteHook = {
      provide: ({ result }) =>
        tagged({
          result,
          tag: "second"
        })
    };
    const joinedFirst = await joinSvelteMiddleware({
      vscode,
      hook: first
    });
    const wrapper = middleware.provideCompletionItem;
    const joinedSecond = await joinSvelteMiddleware({
      vscode,
      hook: second
    });
    assert.equal(middleware.provideCompletionItem, wrapper);
    function ask() {
      return middleware.provideCompletionItem?.(DOCUMENT, POSITION, {}, {}, async () => ["server"]);
    }

    assert.deepEqual(await ask(), ["server", "first", "second"]);
    joinedFirst?.dispose();
    assert.deepEqual(await ask(), ["server", "second"]);
    joinedSecond?.dispose();
    assert.deepEqual(await ask(), ["server"]);
  });

  it("tells a hook the row it asked about next to the server's answer, which is a new object", async () => {
    const middleware: Middleware = {};
    const seen: {
      asked: unknown;
      resolved: unknown;
    }[] = [];
    await joinSvelteMiddleware({
      vscode: fakeVscode(middleware),
      hook: {
        resolve: ({ asked, resolved }) =>
          seen.push({
            asked,
            resolved
          })
      }
    });
    const asked = {
      label: "a"
    };
    const answer = {
      label: "a",
      documentation: "x"
    };
    await middleware.resolveCompletionItem?.(asked, {}, async () => answer);
    assert.equal(seen[0]?.asked, asked);
    assert.equal(seen[0]?.resolved, answer);
    assert.notEqual(seen[0]?.asked, answer);
  });

  it("joins nothing without the Svelte extension", async () => {
    const joined = await joinSvelteMiddleware({
      vscode: Object.assign(JSON.parse("{}"), {
        extensions: {
          getExtension: () => undefined
        }
      }),
      hook: {}
    });
    assert.equal(joined, undefined);
  });
});
