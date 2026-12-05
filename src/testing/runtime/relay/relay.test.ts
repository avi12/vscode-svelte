// The loader's `fetch` over a real `vscode-relay`, against a server on this machine
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { setTimeout } from "node:timers/promises";

import { createGenerationClock } from "#runtime/relay/generation-clock.cjs";
import { createRelay, MAX_REQUEST_BYTES } from "#runtime/relay/relay.cjs";
import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";
import { HOST_VITE_FOLDER } from "#shared/vite/own-vite.ts";
import { until, upstream } from "#testing/runtime/relay/upstream-server.ts";

const SCOPE = "entry";
/** Past the relay's limit of one response. */
const OVER_LIMIT_BYTES = 9 * 1024 * 1024;
/** Time for a request that should not be sent to arrive. */
const SETTLE_MILLISECONDS = 300;

const binary = ensureServerBinary({ name: Binary.RELAY });
const clock = createGenerationClock();
const logged: string[] = [];
const relay = createRelay({
  binary: () => binary,
  packageFolder: HOST_VITE_FOLDER,
  log: message => logged.push(message),
  clock,
  currentScope: () => SCOPE
});

/** A new generation of the entrypoint, the previous ones retired, and a `fetch` as its code has it. */
function swap() {
  const tag = {
    scope: SCOPE,
    generation: clock.next()
  };
  clock.retire(tag);
  return relay.fetchAs(tag);
}

describe("relay", () => {
  after(() => relay.close());

  it("sends once when code swaps mid-request, and the new code gets the whole body", async context => {
    const server = await upstream(context);
    const before = swap();
    const first = before(`${server.url}/slow`, {
      method: "POST",
      body: "ask"
    });
    const hit = await server.hit(0);
    hit.response.write("first half, ");
    const old = await first;
    const next = swap();
    const second = next(`${server.url}/slow`, {
      method: "POST",
      body: "ask"
    });
    await setTimeout(SETTLE_MILLISECONDS);
    hit.response.end("second half");
    const response = await second;
    assert.equal(response.url, `${server.url}/slow`);
    assert.equal(response.clone().redirected, false);
    assert.equal(await response.text(), "first half, second half");
    assert.equal(await old.text(), "first half, second half");
    assert.equal(server.hits.length, 1);
  });

  it("keeps a response the retired code consumed, and drops one the running code did", async context => {
    const server = await upstream(context);
    const first = swap()(`${server.url}/kept`);
    const hit = await server.hit(0);
    const next = swap();
    hit.response.end("kept");
    assert.equal(await (await first).text(), "kept");
    assert.equal(await (await next(`${server.url}/kept`)).text(), "kept");
    assert.equal(server.hits.length, 1);
    const again = swap()(`${server.url}/kept`);
    (await server.hit(1)).response.end("anew");
    assert.equal(await (await again).text(), "anew");
  });

  it("keeps the request a retiring generation aborts", async context => {
    const server = await upstream(context);
    const controller = new AbortController();
    const first = swap()(`${server.url}/teardown`, { signal: controller.signal });
    const hit = await server.hit(0);
    const next = swap();
    controller.abort();
    await assert.rejects(first, { name: "AbortError" });
    const second = next(`${server.url}/teardown`);
    await setTimeout(SETTLE_MILLISECONDS);
    hit.response.end("still here");
    assert.equal(await (await second).text(), "still here");
    assert.equal(server.hits.length, 1);
  });

  it("cancels the request the running code aborts", async context => {
    const server = await upstream(context);
    const controller = new AbortController();
    const run = swap();
    const asked = run(`${server.url}/abort`, { signal: controller.signal });
    const hit = await server.hit(0);
    controller.abort();
    await assert.rejects(asked, { name: "AbortError" });
    await until({
      condition: hit.isCancelled,
      description: "the connection to close"
    });
  });

  it("sends identical requests of one generation separately", async context => {
    const server = await upstream(context);
    const run = swap();
    const both = [run(`${server.url}/twice`), run(`${server.url}/twice`)];
    (await server.hit(0)).response.end("one");
    (await server.hit(1)).response.end("two");
    const texts = await Promise.all(both.map(async asked => (await asked).text()));
    assert.deepEqual(texts.toSorted(), ["one", "two"]);
  });

  it("never answers one user with another's response", async context => {
    const server = await upstream(context);
    function ask({ run, user }: { run: typeof fetch; user: string }) {
      const headers = { authorization: `Bearer ${user}` };
      return run(`${server.url}/me`, { headers });
    }
    const first = ask({
      run: swap(),
      user: "alice"
    });
    const alice = await server.hit(0);
    const second = ask({
      run: swap(),
      user: "bob"
    });
    const bob = await server.hit(1);
    bob.response.end("bob's");
    alice.response.end("alice's");
    assert.equal(await (await second).text(), "bob's");
    assert.equal(await (await first).text(), "alice's");
    assert.deepEqual([alice.authorization, bob.authorization], ["Bearer alice", "Bearer bob"]);
  });

  it("counts a signature that an application's API key does not tell users apart without", async context => {
    const server = await upstream(context);
    function ask(signature: string) {
      const headers = {
        "x-api-key": "application",
        "x-signature": signature
      };
      return swap()(`${server.url}/signed`, { headers });
    }
    const first = ask("alice");
    const alice = await server.hit(0);
    const second = ask("bob");
    (await server.hit(1)).response.end("bob's");
    alice.response.end("alice's");
    assert.equal(await (await second).text(), "bob's");
    assert.equal(await (await first).text(), "alice's");
  });

  it("streams a response over the limit through, and holds it for no one", async context => {
    const server = await upstream(context);
    const first = swap()(`${server.url}/large`);
    (await server.hit(0)).response.end(Buffer.alloc(OVER_LIMIT_BYTES, "a"));
    const large = await first;
    // Past the limit once the whole of it was written, though no one has read yet
    await setTimeout(SETTLE_MILLISECONDS * 3);
    const second = swap()(`${server.url}/large`);
    (await server.hit(1)).response.end("small");
    assert.equal((await (await second).arrayBuffer()).byteLength, "small".length);
    assert.equal((await large.arrayBuffer()).byteLength, OVER_LIMIT_BYTES);
  });

  it("sends a stream or an over-limit request body by Node's own fetch", async context => {
    const server = await upstream(context);
    const run = swap();
    // Held in a constant, as the DOM's types leave out `duplex`, which Node needs for a stream
    const streamed = {
      method: "POST",
      body: new Blob(["streamed"]).stream(),
      duplex: "half"
    };
    const stream = run(`${server.url}/stream`, streamed);
    (await server.hit(0)).response.end("a");
    const large = run(`${server.url}/upload`, {
      method: "POST",
      body: "a".repeat(MAX_REQUEST_BYTES + 1)
    });
    (await server.hit(1)).response.end("b");
    assert.deepEqual([await (await stream).text(), await (await large).text()], ["a", "b"]);
  });

  it("follows redirects, and fails as fetch does", async context => {
    const server = await upstream(context);
    const asked = swap()(`${server.url}/from`);
    (await server.hit(0)).response.writeHead(302, { location: "/to" }).end();
    (await server.hit(1)).response.writeHead(404, { "x-kind": "none" }).end("gone");
    const response = await asked;
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("x-kind"), "none");
    assert.equal(response.url, `${server.url}/to`);
    assert.equal(response.redirected, true);
    assert.equal(await response.text(), "gone");
    const failing = swap()(`${server.url}/cut`);
    (await server.hit(2)).response.destroy();
    await assert.rejects(failing, TypeError);
    assert.deepEqual(logged, []);
  });
});
