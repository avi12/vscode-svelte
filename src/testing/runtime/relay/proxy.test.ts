// The way out the relay takes follows VS Code's `http` settings as they are at each request, over a real `vscode-relay`
// and proxies on this machine
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { TestContext } from "node:test";
import { describe, it } from "node:test";

import { createGenerationClock } from "#runtime/relay/generation-clock.cjs";
import { createRelay } from "#runtime/relay/relay.cjs";
import { ProxyRoute, routeFor } from "#runtime/relay/route.cjs";
import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";
import { HOST_VITE_FOLDER } from "#shared/vite/own-vite.ts";

/** A host no name server knows, so only a proxy answers for it. */
const FAR = "http://far.invalid/data";

/** A proxy that answers for every host itself, with its name and the authorization it was given. */
async function proxy({ context, name }: { context: TestContext; name: string }) {
  const server = createServer((request, response) =>
    response.end(`${name} ${request.url} ${request.headers["proxy-authorization"] ?? "-"}`)
  );
  const listening = Promise.withResolvers<void>();
  server.listen(0, "127.0.0.1", listening.resolve);
  await listening.promise;
  context.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return `http://127.0.0.1:${address.port}`;
}

function route({
  url = FAR,
  settings = {},
  env = {}
}: {
  url?: string;
  settings?: Record<string, unknown>;
  env?: Record<string, string>;
}) {
  return routeFor({
    url: new URL(url),
    settings: {
      get: key => settings[key]
    },
    env
  });
}

describe("proxy", () => {
  it("decides the way out as VS Code does", () => {
    function through(url: string) {
      return {
        through: {
          url,
          authorization: null
        }
      };
    }
    const settings = { proxy: "http://setting:1" };
    const env = {
      HTTPS_PROXY: "http://env:2",
      NO_PROXY: "far.invalid"
    };
    assert.equal(route({}), ProxyRoute.SYSTEM);
    assert.deepEqual(route({ settings }), through("http://setting:1"));
    assert.deepEqual(
      route({
        env: {
          HTTPS_PROXY: "http://env:2"
        }
      }),
      through("http://env:2")
    );
    assert.equal(
      route({
        settings,
        env
      }),
      ProxyRoute.DIRECT
    );
    // A list in the settings takes the place of `NO_PROXY`
    assert.deepEqual(
      route({
        settings: {
          ...settings,
          noProxy: ["other.invalid"]
        },
        env
      }),
      through("http://setting:1")
    );
    assert.equal(
      route({
        url: "http://api.far.invalid:8080/",
        settings: {
          ...settings,
          noProxy: ["far.invalid:8080"]
        }
      }),
      ProxyRoute.DIRECT
    );
    assert.equal(
      route({
        url: "http://localhost:3000/",
        settings
      }),
      ProxyRoute.DIRECT
    );
    assert.equal(
      route({
        settings: {
          ...settings,
          proxySupport: "off"
        }
      }),
      ProxyRoute.DIRECT
    );
    for (const key of ["fetchAdditionalSupport", "systemCertificates"]) {
      assert.equal(
        route({
          settings: {
            [key]: false
          }
        }),
        undefined
      );
    }
    assert.equal(
      route({
        settings: {
          electronFetch: true
        }
      }),
      undefined
    );
  });

  it("sends through the proxy in the settings, and a changed one applies to the next request", async context => {
    const [first, second] = await Promise.all([
      proxy({
        context,
        name: "first"
      }),
      proxy({
        context,
        name: "second"
      })
    ]);
    const settings: Record<string, unknown> = { proxy: first };
    const binary = ensureServerBinary({ name: Binary.RELAY });
    const relay = createRelay({
      binary: () => binary,
      packageFolder: HOST_VITE_FOLDER,
      log() {},
      clock: createGenerationClock(),
      currentScope: () => "entry",
      httpSettings: () => ({ get: key => settings[key] })
    });
    context.after(() => relay.close());

    async function ask() {
      const response = await relay.fetch(FAR);
      return response.text();
    }
    assert.equal(await ask(), `first ${FAR} -`);
    settings["proxy"] = second;
    settings["proxyAuthorization"] = "Basic c2VjcmV0";
    assert.equal(await ask(), `second ${FAR} Basic c2VjcmV0`);
    settings["noProxy"] = ["far.invalid"];
    await assert.rejects(ask(), TypeError);
  });
});
