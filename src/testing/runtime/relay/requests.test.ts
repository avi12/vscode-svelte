// `defineRequest` as a built extension runs it: Node's own `fetch`, and no relay
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { defineRequest } from "#entrypoint/define.ts";
import type * as lifecycle from "#runtime/entrypoints/lifecycle.cjs";
import { until, upstream } from "#testing/runtime/relay/upstream-server.ts";

const { createExtension }: typeof lifecycle = createRequire(import.meta.url)("#runtime/entrypoints/lifecycle.cjs");

test("a built extension hands each response, or failure, to the request's handlers", async context => {
  const server = await upstream(context);
  const handled: string[] = [];
  const definition = defineRequest<string>({
    id: "built",
    async onResponse({ response, tag }) {
      handled.push(`${tag} ${await response.text()}`);
    },
    onError({ tag }) {
      handled.push(`${tag} failed`);
    }
  });
  // Sent before the extension activates, so it waits for the handler
  const sent = definition.send({
    input: `${server.url}/built`,
    tag: "first"
  });
  const extension = createExtension({
    vscode: Object({}),
    entrypoints: [
      {
        name: "built",
        load: async () => ({ default: definition })
      }
    ]
  });
  const subscriptions: { dispose(): unknown }[] = [];
  await extension.activate(Object({ subscriptions }));
  (await server.hit(0)).response.end("body");
  await sent;
  const failing = definition.send({
    input: `${server.url}/cut`,
    tag: "second"
  });
  (await server.hit(1)).response.destroy();
  await failing;
  await until({
    condition: () => handled.length === 2,
    description: "both outcomes"
  });
  assert.deepEqual(handled, ["first body", "second failed"]);
});
