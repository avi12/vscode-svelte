// The proxy plugin: plugins added and removed under a language service tsserver keeps
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setTimeout } from "node:timers/promises";

import { POLL_MILLISECONDS as FILE_POLL } from "#runtime/companions/poll-file.ts";
import { createProxy } from "#runtime/companions/typescript-proxy.ts";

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

  it("hands each plugin its own configuration, and releases the layers newest first before making them again", async context => {
    const folder = mkdtempSync(path.join(tmpdir(), "vscode-svelte-proxy-"));
    context.after(() =>
      rmSync(folder, {
        recursive: true,
        force: true
      })
    );
    const events: string[] = [];
    Object.assign(globalThis, { proxyEvents: events });
    function plugin(name: string) {
      const file = path.join(folder, `${name}.cjs`);
      writeFileSync(
        file,
        `module.exports = () => ({
          create(info) { proxyEvents.push("create ${name} " + JSON.stringify(info.config)); return info.languageService; },
          release: () => proxyEvents.push("release ${name}"),
          onConfigurationChanged: config => proxyEvents.push("configure ${name} " + JSON.stringify(config))
        });`
      );
      return {
        name,
        entry: file
      };
    }
    const list = path.join(folder, "package.json");
    writeFileSync(list, JSON.stringify({ plugins: ["first", "second"].map(plugin) }));
    const proxy = createProxy(Object({ listFile: list }));
    proxy.create(
      Object({
        languageService: {},
        config: {
          first: {
            level: 1
          }
        },
        project: {
          refreshDiagnostics() {}
        }
      })
    );
    proxy.onConfigurationChanged?.({
      first: {
        level: 1
      },
      second: {
        level: 2
      }
    });
    assert.deepEqual(events.splice(0), [
      'configure first {"level":1}',
      'create first {"level":1,"name":"first"}',
      'create second {"name":"second"}',
      'configure second {"level":2}'
    ]);

    // The poller takes the file's first stat asynchronously; a write before it is the file as it was
    await setTimeout(FILE_POLL * 2);
    writeFileSync(list, JSON.stringify({ plugins: [plugin("second")] }));
    const deadline = performance.now() + WAIT_MILLISECONDS;
    while (events.length === 0 && performance.now() < deadline) {
      await setTimeout(POLL_MILLISECONDS);
    }
    assert.deepEqual(events, ["release second", "release first", 'create second {"level":2,"name":"second"}']);
  });
});
