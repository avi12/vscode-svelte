// What a swap must leave running although the library's code made it: a device page's server, and the connections of
// Node's own `fetch`, whose pool the whole extension host shares
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { test } from "node:test";

import type * as processHandles from "#runtime/native/modules/tracked/process-handles.cjs";
import { closeServer, listen } from "#web/device-page/server.ts";

const load = createRequire(import.meta.url);
const { claimWith }: typeof processHandles = load("#runtime/native/modules/tracked/process-handles.cjs");
/** `createStackOwner`, as far as this test gives it handles. */
type CreateStackOwner = (parts: {
  handles: {
    isEntered: () => boolean;
    own: (parts: { handle: unknown; cancel: () => unknown }) => void;
    forget: (handle: unknown) => void;
  };
  isDependency: (file: string) => boolean;
  fetch: undefined;
}) => { claim: processHandles.Claimant };
const { createStackOwner }: { createStackOwner: CreateStackOwner } = load(
  "#runtime/native/modules/tracked/stack-owner.cjs"
);

/** Claims for the library and this test as the loader does, and answers what ends it all, as a swap does. */
function generation() {
  const ends = new Map<unknown, () => unknown>();
  const owner = createStackOwner({
    handles: {
      isEntered: () => false,
      own({ handle, cancel }) {
        ends.set(handle, cancel);
      },
      forget(handle) {
        ends.delete(handle);
      }
    },
    isDependency: file => !file.includes("node_modules"),
    fetch: undefined
  });
  const release = claimWith({
    token: "lasting-handles-test",
    claimant: owner.claim
  });
  return {
    swap() {
      for (const end of ends.values()) {
        end();
      }
    },
    release
  };
}

test("a device page's server listens on after a swap", async context => {
  const { swap, release } = generation();
  const entry = await listen();
  context.after(() => {
    release();
    closeServer(entry);
  });
  swap();
  assert.ok(entry.server.listening);
});

test("a request by Node's own fetch goes on after a swap", async context => {
  const { promise: asked, resolve } = Promise.withResolvers<ServerResponse>();
  const upstream = createServer((_request, response) => {
    response.write("first,");
    resolve(response);
  }).listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const address = upstream.address();
  assert.ok(typeof address === "object" && address);
  const { swap, release } = generation();
  context.after(() => {
    release();
    upstream.close();
    upstream.closeAllConnections();
  });
  const response = await fetch(`http://127.0.0.1:${address.port}/`);
  const answer = await asked;
  swap();
  answer.end("last");
  assert.equal(await response.text(), "first,last");
});
