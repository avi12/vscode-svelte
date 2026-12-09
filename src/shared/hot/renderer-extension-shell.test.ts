import assert from "node:assert/strict";
import { test } from "node:test";

import { hotRendererExtension } from "./renderer-extension-shell.ts";

/** A parent as `markdown-it`'s renderer is: it runs each extension once, on its one parser. */
function markdownParent() {
  const rules: Record<string, string> = {};
  const parser = {
    renderer: {
      rules
    }
  };
  const hooks: { postRender(): unknown }[] = [];
  const rendered: unknown[] = [];
  return {
    parser,
    hooks,
    rendered,
    api: {
      extendMarkdownIt(extend: (target: typeof parser) => void) {
        extend(parser);
      },
      registerHook(hook: { postRender(): unknown }) {
        hooks.push(hook);
      },
      renderOutputItem(item: { id: string }) {
        rendered.push([item.id, { ...parser.renderer.rules }]);
      }
    }
  };
}

test("an extending renderer's new version takes the old one's place in its parent, which is hooked once", async () => {
  const parent = markdownParent();
  let version = "1";
  const checks: (() => Promise<void>)[] = [];
  function extension(name: string) {
    return {
      async activate(context: unknown) {
        const api: ReturnType<typeof markdownParent>["api"] = await Object(context).getRenderer("parent");
        api.extendMarkdownIt(parser => {
          parser.renderer.rules[name] = name;
        });
        api.registerHook({ postRender: () => name });
        return Object();
      }
    };
  }
  const activate = hotRendererExtension({
    bundle: "impl.js",
    versionFile: "version.json",
    load: async url => extension(url.endsWith("=1") ? "first" : "second"),
    read: async () => version,
    later(next) {
      checks.push(next);
    }
  });
  await activate({ getRenderer: async () => parent.api });
  parent.api.renderOutputItem({ id: "cell" });

  version = "2";
  await checks.shift()?.();
  assert.deepEqual(parent.parser.renderer.rules, { second: "second" });
  assert.equal(parent.hooks.length, 1);
  assert.equal(parent.hooks[0]?.postRender(), "second");
  assert.deepEqual(parent.rendered.at(-1), ["cell", { second: "second" }]);
});
