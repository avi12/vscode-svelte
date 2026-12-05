import assert from "node:assert/strict";
import { request } from "node:http";
import { describe, it } from "node:test";

import { DeviceFeature, permissionsPolicy } from "#web/device-page/features.ts";
import { decodeMessage, encodeMessage } from "#web/page/wire.ts";

import { createFake } from "./fake-host.ts";

async function serve() {
  const fake = createFake();
  const id = `devices-${Math.random()}`;
  const first = fake.generation({ id });
  const served = await first.web.devicePage({
    page: "camera",
    allow: [DeviceFeature.CAMERA]
  });
  return {
    fake,
    id,
    first,
    served,
    origin: new URL(served.url).origin
  };
}

function post({ url, origin, message }: { url: string; origin: string; message: unknown }) {
  return fetch(new URL("messages", url), {
    method: "POST",
    headers: {
      Origin: origin
    },
    body: encodeMessage(message)
  });
}

function statusUnderHost({ url, host }: { url: string; host: string }) {
  const { promise, resolve, reject } = Promise.withResolvers<number | undefined>();
  const options = {
    headers: {
      Host: host
    }
  };
  request(url, options, response => {
    response.resume();
    resolve(response.statusCode);
  })
    .on("error", reject)
    .end();
  return promise;
}

describe("a device page", () => {
  it("allows no device unless named", () => {
    assert.match(permissionsPolicy([]), /^camera=\(\), microphone=\(\)/);
    assert.doesNotMatch(permissionsPolicy([]), /self/);
    const policy = permissionsPolicy([DeviceFeature.USB]);
    assert.match(policy, /usb=\(self\)/);
    assert.match(policy, /camera=\(\)/);
    assert.match(policy, /display-capture=\(\)/);
  });

  it("serves only under its own path and address", async () => {
    const { served, origin } = await serve();
    try {
      const shell = await fetch(served.url);
      assert.match(shell.headers.get("permissions-policy") ?? "", /camera=\(self\), microphone=\(\)/);
      assert.match(await shell.text(), /files\/camera\.js/);
      assert.equal((await fetch(`${origin}/`)).status, 404);
      assert.equal(
        await statusUnderHost({
          url: served.url,
          host: "evil.example"
        }),
        403
      );
      assert.equal((await fetch(new URL("files/%2e%2e%5csecret", served.url))).status, 404);
    } finally {
      served.close();
    }
  });

  it("takes messages of its own origin, and keeps them for the next generation", async () => {
    const { fake, id, first, served, origin } = await serve();
    try {
      const refused = await post({
        url: served.url,
        origin: "https://example.com",
        message: "forged"
      });
      assert.equal(refused.status, 403);
      const seen: unknown[] = [];
      served.webview.onDidReceiveMessage(message => seen.push(message));
      await post({
        url: served.url,
        origin,
        message: "one"
      });
      first.end();
      const second = fake.generation({ id });
      const next = await second.web.devicePage({ page: "camera" });
      assert.equal(next.url, served.url);
      await post({
        url: next.url,
        origin,
        message: new Uint8Array([1, 2])
      });
      const later = Promise.withResolvers<unknown>();
      next.webview.onDidReceiveMessage(later.resolve);
      assert.deepEqual(await later.promise, new Uint8Array([1, 2]));
      assert.deepEqual(seen, ["one"]);
      // The new generation's `allow` applies
      assert.match((await fetch(next.url)).headers.get("permissions-policy") ?? "", /^camera=\(\)/);
    } finally {
      served.close();
    }
  });

  it("sends what the host posts to the open page", async () => {
    const { served } = await serve();
    try {
      assert.equal(await served.webview.postMessage("nobody"), false);
      const stream = await fetch(new URL("events", served.url));
      const reader = stream.body?.getReader();
      assert.ok(reader);
      await reader.read();
      assert.equal(served.isOpen, true);
      assert.equal(await served.webview.postMessage({ data: Buffer.from("hi") }), true);
      const { value } = await reader.read();
      const text = new TextDecoder().decode(value).replace(/^data: /, "");
      assert.deepEqual(decodeMessage(text), { data: new TextEncoder().encode("hi") });
      await reader.cancel();
    } finally {
      served.close();
    }
  });

  it("reveals an open page without a URL, which would load it anew", async () => {
    const { fake, served } = await serve();
    try {
      await served.show();
      assert.equal(fake.asked.at(-1), "command:workbench.action.browser.open");
    } finally {
      served.close();
    }
  });
});
