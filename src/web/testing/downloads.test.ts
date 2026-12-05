import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { setImmediate as tick } from "node:timers/promises";

import { DownloadLocation } from "#web/chrome/downloads/downloads.ts";
import type { DownloadDelta } from "#web/chrome/downloads/types.ts";

import { createFake } from "./fake-host.ts";

const BODY = "0123456789";
const root = mkdtempSync(path.join(tmpdir(), "web-downloads-"));
/** Ends the response the server is holding open. */
const held: (() => void)[] = [];
const server = createServer((request, response) => {
  const range = /bytes=(\d+)-/.exec(request.headers.range ?? "")?.[1];
  const start = Number(range ?? 0);
  response.writeHead(range ? 206 : 200, {
    "accept-ranges": "bytes",
    "content-length": BODY.length - start,
    "content-disposition": 'attachment; filename="..\\..\\evil:name.txt"'
  });

  if (request.url === "/slow" && !range) {
    response.write(BODY.slice(0, 4));
    held.push(() => response.end(BODY.slice(4)));
    return;
  }

  response.end(BODY.slice(start));
});
let origin = "";

before(async () => {
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  origin = `http://127.0.0.1:${typeof address === "object" ? address?.port : 0}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
  rmSync(root, {
    recursive: true,
    force: true
  });
});

function setup(id: string) {
  const fake = createFake();
  fake.answers.workspace = mkdtempSync(path.join(root, `${id}-`));
  const options = {
    downloads: {
      location: DownloadLocation.WORKSPACE
    }
  };
  return {
    fake,
    folder: fake.answers.workspace,
    next: () =>
      fake.generation({
        id,
        options
      })
  };
}

type Web = ReturnType<ReturnType<typeof createFake>["generation"]>["web"];

function ended(web: Web) {
  return new Promise<DownloadDelta>(resolve => {
    web.chrome.downloads.onChanged.addListener(delta => {
      if (delta.state && delta.state.current !== "in_progress") {
        resolve(delta);
      }
    });
  });
}

describe("downloads", () => {
  it("refuses other protocols and names that leave the folder", async () => {
    const { web } = setup("refusals").next();
    await assert.rejects(web.chrome.downloads.download({ url: "file:///etc/passwd" }), /only http/);
    for (const filename of ["../x", "a/../../x", "/x", "C:\\x", "a//b", "nul", "x. "]) {
      await assert.rejects(
        web.chrome.downloads.download({
          url: "data:,a",
          filename
        }),
        /Invalid filename/,
        filename
      );
    }
  });

  it("never replaces a file silently", async () => {
    const { fake, folder, next } = setup("conflicts");
    const { web } = next();
    writeFileSync(path.join(folder, "a.txt"), "mine");
    let done = ended(web);
    await web.chrome.downloads.download({
      url: "data:,new",
      filename: "a.txt"
    });
    await done;
    assert.equal(readFileSync(path.join(folder, "a (1).txt"), "utf8"), "new");
    done = ended(web);
    await web.chrome.downloads.download({
      url: "data:,new",
      filename: "a.txt",
      conflictAction: "overwrite"
    });
    assert.equal((await done).error?.current, "USER_CANCELED");
    assert.equal(readFileSync(path.join(folder, "a.txt"), "utf8"), "mine");
    fake.answers.confirm = true;
    done = ended(web);
    await web.chrome.downloads.download({
      url: "data:,new",
      filename: "a.txt",
      conflictAction: "overwrite"
    });
    await done;
    assert.equal(readFileSync(path.join(folder, "a.txt"), "utf8"), "new");
    assert.deepEqual(readdirSync(folder).sort(), ["a (1).txt", "a.txt"]);
  });

  it("sanitizes the server's name", async () => {
    const { folder, next } = setup("names");
    const { web } = next();
    const done = ended(web);
    const id = await web.chrome.downloads.download({ url: `${origin}/file` });
    await done;
    const [item] = await web.chrome.downloads.search({ id });
    assert.equal(item?.filename, path.join(folder, "evil_name.txt"));
    assert.equal(item.exists, true);
  });

  it("goes on through a swap and tells the new listeners", async () => {
    const { folder, next } = setup("swap");
    const first = next();
    let oldCalls = 0;
    const started = new Promise<void>(resolve => {
      first.web.chrome.downloads.onChanged.addListener(delta => {
        oldCalls++;

        if (delta.totalBytes) {
          resolve();
        }
      });
    });
    await first.web.chrome.downloads.download({
      url: `${origin}/slow`,
      filename: "slow.bin"
    });
    await started;
    first.end();
    const before = oldCalls;
    const second = next();
    const done = ended(second.web);
    held.at(-1)?.();
    await done;
    assert.equal(oldCalls, before);
    assert.equal(readFileSync(path.join(folder, "slow.bin"), "utf8"), BODY);
  });

  it("pauses, resumes with a range, and forgets on erase", async () => {
    const { folder, next } = setup("pause");
    const { web } = next();
    const started = new Promise<void>(resolve => {
      web.chrome.downloads.onChanged.addListener(delta => delta.totalBytes && resolve());
    });
    const id = await web.chrome.downloads.download({
      url: `${origin}/slow`,
      filename: "p.bin"
    });
    await started;
    // Only bytes already on disk are left out of the second request
    while ((await web.chrome.downloads.search({ id }))[0]?.bytesReceived !== 4) {
      await tick();
    }

    await web.chrome.downloads.pause(id);
    const done = ended(web);
    await web.chrome.downloads.resume(id);
    await done;
    assert.equal(readFileSync(path.join(folder, "p.bin"), "utf8"), BODY);
    assert.deepEqual(await web.chrome.downloads.erase({}), [id]);
  });
});
