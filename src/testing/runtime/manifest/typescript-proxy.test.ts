// The proxy plugin: plugins added and removed under a language service tsserver keeps
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setTimeout } from "node:timers/promises";

import createProxy from "#runtime/companions/typescript-proxy.cjs";

const POLL_MILLISECONDS = 25;
const WAIT_MILLISECONDS = 10_000;

describe("the TypeScript proxy plugin", () => {
  it("wraps the service with the listed plugins and again when the list changes", async () => {
    const folder = mkdtempSync(path.join(tmpdir(), "vscode-svelte-proxy-"));
    function plugin(name: string) {
      const file = path.join(folder, `${name}.cjs`);
      writeFileSync(
        file,
        `module.exports = () => ({ create: ({ languageService }) => ({ ...languageService, hover: () => languageService.hover() + " ${name}" }) });`
      );
      return {
        name,
        entry: file
      };
    }
    const list = path.join(folder, "package.json");
    function listPlugins(...names: string[]) {
      writeFileSync(list, JSON.stringify({ plugins: names.map(plugin) }));
    }
    listPlugins("first");
    let refreshes = 0;
    const proxy = createProxy(Object({ listFile: list }));
    const service = Object(
      proxy.create(
        Object({
          languageService: {
            hover: () => "base"
          },
          config: {},
          project: {
            refreshDiagnostics: () => refreshes++
          }
        })
      )
    );
    assert.equal(service.hover(), "base first");

    async function settled(expected: string) {
      const deadline = performance.now() + WAIT_MILLISECONDS;
      while (service.hover() !== expected && performance.now() < deadline) {
        await setTimeout(POLL_MILLISECONDS);
      }
      assert.equal(service.hover(), expected);
    }
    listPlugins("first", "second");
    await settled("base first second");
    listPlugins();
    await settled("base");
    assert.equal(refreshes, 2);
  });
});
