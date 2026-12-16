import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

import { UNINSTALL_SCRIPT, UNINSTALL_SCRIPT_FILE } from "#web/chrome/runtime/uninstall-script.ts";
import { UNINSTALL_FILE } from "#web/chrome/runtime/uninstall-url.ts";

import { createFake } from "./fake-host.ts";

const scratch = mkdtempSync(path.join(tmpdir(), "uninstall-url-"));
after(() => {
  rmSync(scratch, {
    recursive: true,
    force: true
  });
});

describe("runtime.setUninstallURL", () => {
  it("keeps an http or https URL in the global storage, and forgets it for an empty one", async () => {
    const fake = createFake();
    const { web } = fake.generation({ id: "uninstall" });
    await web.chrome.runtime.setUninstallURL("https://example.com/bye?a=1&b=2");
    const [file] = [...fake.files].filter(([url]) => url.endsWith(UNINSTALL_FILE));
    assert.ok(file);
    assert.deepEqual(JSON.parse(new TextDecoder().decode(file[1] ?? new Uint8Array())), {
      url: "https://example.com/bye?a=1&b=2"
    });
    await web.chrome.runtime.setUninstallURL("");
    assert.equal([...fake.files].filter(([url]) => url.endsWith(UNINSTALL_FILE)).length, 0);
    await web.chrome.runtime.setUninstallURL("");
  });

  it("rejects anything but http or https, naming both", async () => {
    const fake = createFake();
    const { web } = fake.generation({ id: "uninstall-bad" });
    for (const url of ["ftp://example.com", "javascript:alert(1)", "example.com", "file:///etc/passwd"]) {
      await assert.rejects(web.chrome.runtime.setUninstallURL(url), /http or https/u, url);
    }
  });
});

describe("the vscode:uninstall script", () => {
  function run({ url, name }: { url: string | undefined; name: string }) {
    const folder = mkdtempSync(path.join(scratch, "run-"));
    const extension = path.join(folder, "extension");
    mkdirSync(path.join(extension, "out"), { recursive: true });
    writeFileSync(
      path.join(extension, "package.json"),
      JSON.stringify({
        publisher: "Me",
        name
      })
    );
    const script = path.join(extension, "out", UNINSTALL_SCRIPT_FILE);
    writeFileSync(script, UNINSTALL_SCRIPT);
    const storage = path.join(folder, "data", "User", "globalStorage", `me.${name}`);
    mkdirSync(storage, { recursive: true });

    if (url !== undefined) {
      writeFileSync(path.join(storage, UNINSTALL_FILE), JSON.stringify({ url }));
    }

    const opener = path.join(folder, "opener.cjs");
    const opened = path.join(folder, "opened.txt");
    writeFileSync(opener, `require("node:fs").writeFileSync(${JSON.stringify(opened)}, process.argv[2]);`);
    const { status } = spawnSync(process.execPath, [script], {
      env: {
        ...process.env,
        VSCODE_SVELTE_USER_DATA: path.join(folder, "data"),
        VSCODE_SVELTE_OPENER: opener
      }
    });
    return {
      status,
      opened
    };
  }

  function readOpened(file: string) {
    try {
      return readFileSync(file, "utf8");
    } catch {
      return undefined;
    }
  }

  it("opens the URL the extension kept, found by publisher.name", async () => {
    const { status, opened } = run({
      url: "https://example.com/bye",
      name: "found"
    });
    assert.equal(status, 0);
    // The opener runs detached
    await new Promise<void>(resolve => {
      setTimeout(resolve, 1000);
    });
    assert.equal(readOpened(opened), "https://example.com/bye");
  });

  it("opens nothing when none was set, or the file holds something else than a web URL", async () => {
    for (const url of [undefined, "javascript:alert(1)"]) {
      const { status, opened } = run({
        url,
        name: `none${String(url)}`.replaceAll(/\W/gu, "")
      });
      assert.equal(status, 0);
      await new Promise<void>(resolve => {
        setTimeout(resolve, 300);
      });
      assert.equal(readOpened(opened), undefined);
    }
  });
});
