import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import type * as lifecycle from "#runtime/entrypoints/lifecycle.cjs";
import type * as generationsModule from "#runtime/host/generations.cjs";
import type * as publicApiModule from "#runtime/swap/public-api.cjs";

const load = createRequire(import.meta.url);
const { createExtension, publicApiOf }: typeof lifecycle = load("#runtime/entrypoints/lifecycle.cjs");
const { createGenerations }: typeof generationsModule = load("#runtime/host/generations.cjs");
const { adoptMarkdown }: typeof publicApiModule = load("#runtime/swap/public-api.cjs");

class Api {
  readonly #name: string;

  constructor(name: string) {
    this.#name = name;
  }

  greet() {
    return this.#name;
  }
}

function returning(value: unknown) {
  return {
    default: {
      kind: "extension",
      activate: () => value
    }
  };
}

function dev({ isMarkdown = false } = {}) {
  const commands: string[] = [];
  const messages: string[] = [];
  const context = JSON.parse("{}");
  context.subscriptions = [];
  context.extension = {
    packageJSON: {
      contributes: isMarkdown ? { "markdown.markdownItPlugins": true } : {}
    }
  };
  const generations = createGenerations({
    context,
    live: {
      api: {
        commands: {
          async executeCommand(command: string) {
            commands.push(command);
          }
        }
      },
      wrapContext: () => context,
      runInScope: ({ task }) => task(),
      disposeGeneration: () => [],
      adoptViews: async () => []
    },
    log: message => messages.push(message)
  });
  return {
    generations,
    context,
    commands,
    messages,
    async swap(name: string, value: unknown) {
      const isActivated = await generations.switchTo({
        entrypoint: {
          name,
          file: `${name}.ts`
        },
        exported: returning(value)
      });
      await generations.adoptViews();
      return isActivated;
    }
  };
}

test("the value of the only entrypoint that returns one is the exports, as it is", () => {
  for (const value of [new Api("one"), () => 1, 7, null]) {
    const exported = publicApiOf([
      {
        name: "a",
        value
      },
      {
        name: "b",
        value: undefined
      }
    ]);
    assert.equal(exported, value);
  }
});

test("a built extension merges plain objects and rejects clashes and what cannot merge", async () => {
  function activate(...values: unknown[]) {
    const extension = createExtension({
      vscode: JSON.parse("{}"),
      entrypoints: values.map((value, index) => ({
        name: `e${index}`,
        load: async () => returning(value)
      }))
    });
    return extension.activate(JSON.parse("{}"));
  }

  assert.deepEqual(await activate({ one: 1 }, { two: 2 }), {
    one: 1,
    two: 2
  });
  await assert.rejects(activate({ one: 1 }, { one: 2 }), /e0 and e1 both export one/);
  await assert.rejects(activate({ one: 1 }, new Api("x")), /plain object/);
});

test("under the loader the same stand-in follows each swap", async () => {
  const { generations, swap } = dev();
  await swap("a", new Api("first"));
  const api: Api = generations.handOut();
  const held = api.greet;
  assert.equal(api.greet(), "first");
  assert.ok(api instanceof Api);
  await swap("a", new Api("second"));
  assert.equal(api.greet(), "second");
  assert.equal(held.call(api), "first");
  await swap("b", { extra: true });
  assert.equal(api.greet(), "second");
  await generations.stop("a");
  assert.deepEqual({ ...api }, {});
});

test("a swap that clashes keeps the previous version and its exports", async () => {
  const { generations, messages, swap } = dev();
  await swap("a", { one: 1 });
  await swap("b", { two: 2 });
  const api: Record<string, number> = generations.handOut();
  assert.equal(await swap("b", { one: 3 }), false);
  assert.deepEqual(
    { ...api },
    {
      one: 1,
      two: 2
    }
  );
  assert.match(messages.join("\n"), /both export one/);
});

test("an exported function stays callable, and another kind of value asks for a reload", async () => {
  const { generations, messages, swap } = dev();
  await swap("a", () => 1);
  const api: () => number = generations.handOut();
  await swap("a", () => 2);
  assert.equal(api(), 2);
  assert.deepEqual(messages, []);
  await swap("a", 5);
  assert.match(messages.join("\n"), /window reload/);
});

test("Markdown gets an extendMarkdownIt that follows swaps, and the preview is refreshed after each", async () => {
  const { generations, commands, swap } = dev({ isMarkdown: true });
  await swap("a", undefined);
  const api: { extendMarkdownIt: (parser: string) => string } = generations.handOut();
  assert.deepEqual(commands, []);
  assert.equal(api.extendMarkdownIt("md"), "md");
  await swap("a", { extendMarkdownIt: (parser: string) => `${parser}+plugin` });
  assert.equal(api.extendMarkdownIt("md"), "md+plugin");
  assert.deepEqual(commands, ["markdown.api.reloadPlugins"]);
});

test("without the contribution nothing is refreshed", async () => {
  const { generations, commands, swap } = dev();
  await swap("a", {});
  generations.handOut();
  await swap("a", {});
  assert.deepEqual(commands, []);
});

test("an extension that returns nothing yet can add extendMarkdownIt and the contribution while it runs", async () => {
  const { generations, context, swap } = dev();
  await swap("a", undefined);
  const api: { extendMarkdownIt: (parser: string) => string } = generations.handOut();
  await swap("a", { extendMarkdownIt: (parser: string) => `${parser}+plugin` });
  // Not contributed, though the installed manifest has Markdown ask
  assert.equal(api.extendMarkdownIt("md"), "md");
  adoptMarkdown({
    description: context.extension.packageJSON,
    contributes: {
      "markdown.markdownItPlugins": true
    }
  });
  assert.equal(api.extendMarkdownIt("md"), "md+plugin");
});
