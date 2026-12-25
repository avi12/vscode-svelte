import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { DIRECTORY_ENV, installBinaries, MIRROR_ENV, parseTargets, selectTarget } from "#install-binaries";

const VERSION = "1.2.3";
const MACHINE = {
  platform: "linux",
  arch: "x64",
  isMusl: false
};
const TARGET = "linux-x64";
const ASSET = `vscode-svelte-${TARGET}-${VERSION}.tgz`;

const servers: Server[] = [];
const scratch = mkdtempSync(path.join(tmpdir(), "install-binaries-"));
after(() => {
  for (const server of servers) {
    server.closeAllConnections();
  }

  rmSync(scratch, {
    recursive: true,
    force: true
  });
});

/** An archive of one binary, packed by the system's `tar`, as the release does. */
function makeArchive(name: string) {
  const source = path.join(scratch, `${name}-source`);
  mkdirSync(source, { recursive: true });
  writeFileSync(path.join(source, "vscode-hot"), "binary");
  const archive = path.join(scratch, `${name}-archive`);
  mkdirSync(archive, { recursive: true });
  const { status } = spawnSync("tar", ["-czf", ASSET, "-C", path.relative(archive, source), "."], {
    cwd: archive
  });
  assert.equal(status, 0);
  const file = path.join(archive, ASSET);
  return {
    archive,
    sha256: createHash("sha256").update(readFileSync(file)).digest("hex")
  };
}

/** A package folder holding the `binaries.json` of a release that lists the asset with `sha256`. */
function makePackage({ name, sha256 }: { name: string; sha256: string }) {
  const root = path.join(scratch, `${name}-package`);
  mkdirSync(root, { recursive: true });
  writeFileSync(
    path.join(root, "binaries.json"),
    JSON.stringify({
      version: VERSION,
      assets: {
        [TARGET]: {
          file: ASSET,
          sha256,
          size: 1
        }
      }
    })
  );
  return root;
}

function serve(folder: string) {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(request.url ?? "");
    const file = path.join(folder, path.basename(request.url ?? ""));
    if (!existsSync(file)) {
      response.writeHead(404).end();
      return;
    }

    response.writeHead(200).end(readFileSync(file));
  });
  servers.push(server);
  return new Promise<{
    base: string;
    requests: string[];
  }>(resolve => {
    server.listen(0, "127.0.0.1", () => {
      const address: AddressInfo | string | null = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      resolve({
        base: `http://127.0.0.1:${port}/releases`,
        requests
      });
    });
  });
}

test("picks the target of a glibc machine, and refuses musl and unknown ones", () => {
  assert.deepEqual(selectTarget(MACHINE), { target: TARGET });
  assert.deepEqual(
    selectTarget({
      platform: "win32",
      arch: "arm64"
    }),
    { target: "win32-arm64" }
  );
  assert.match(
    selectTarget({
      ...MACHINE,
      isMusl: true
    }).problem ?? "",
    /musl/u
  );
  assert.match(
    selectTarget({
      platform: "freebsd",
      arch: "x64"
    }).problem ?? "",
    /no prebuilt binaries/u
  );
});

test("downloads from the mirror, verifies, unpacks to bin/<target>, and skips when installed", async () => {
  const { archive, sha256 } = makeArchive("mirror");
  const root = makePackage({
    name: "mirror",
    sha256
  });
  const server = await serve(archive);
  const options = {
    root,
    ...MACHINE,
    env: {
      [MIRROR_ENV]: server.base
    }
  };
  const first = await installBinaries(options);
  assert.equal(first.status, "installed", first.message);
  assert.equal(readFileSync(path.join(root, "bin", TARGET, "vscode-hot"), "utf8"), "binary");
  assert.deepEqual(server.requests, [`/releases/${ASSET}`]);
  const second = await installBinaries(options);
  assert.equal(second.status, "present");
  assert.equal(server.requests.length, 1);
});

test("refuses a download whose sha256 differs, and leaves nothing behind", async () => {
  const { archive } = makeArchive("mismatch");
  const root = makePackage({
    name: "mismatch",
    sha256: "0".repeat(64)
  });
  const server = await serve(archive);
  const result = await installBinaries({
    root,
    ...MACHINE,
    env: {
      [MIRROR_ENV]: server.base
    }
  });
  assert.equal(result.status, "failed");
  assert.match(result.message, /sha256/u);
  assert.deepEqual(readdirSync(path.join(root, "bin")), []);
});

test("reads the asset from the folder the environment names, without a network", async () => {
  const { archive, sha256 } = makeArchive("directory");
  const root = makePackage({
    name: "directory",
    sha256
  });
  const result = await installBinaries({
    root,
    ...MACHINE,
    env: {
      [DIRECTORY_ENV]: archive
    }
  });
  assert.equal(result.status, "installed", result.message);
  assert.ok(existsSync(path.join(root, "bin", TARGET, "vscode-hot")));
});

test("names a failed download, and does nothing for a checkout or an unknown machine", async () => {
  const empty = path.join(scratch, "empty");
  mkdirSync(empty, { recursive: true });
  const unreachable = await installBinaries({
    root: makePackage({
      name: "down",
      sha256: "0".repeat(64)
    }),
    ...MACHINE,
    env: {
      [MIRROR_ENV]: (await serve(empty)).base
    }
  });
  assert.equal(unreachable.status, "failed");
  assert.match(unreachable.message, /404/u);
  const checkout = await installBinaries({
    root: empty,
    ...MACHINE,
    env: {}
  });
  assert.equal(checkout.status, "skipped");
  const unknown = await installBinaries({
    root: makePackage({
      name: "unknown",
      sha256: "0"
    }),
    platform: "freebsd",
    arch: "x64",
    isMusl: false,
    env: {}
  });
  assert.equal(unknown.status, "failed");
});

test("parses --target as a repeat, a comma list or all, and names the valid ones for an unknown", () => {
  assert.deepEqual(
    parseTargets({
      argv: ["--target", "linux-x64", "--target", "darwin-arm64,linux-x64"],
      env: {}
    }),
    { targets: ["linux-x64", "darwin-arm64"] }
  );
  assert.equal(
    parseTargets({
      argv: ["--target", "all"],
      env: {}
    }).targets?.length,
    6
  );
  assert.deepEqual(
    parseTargets({
      argv: [],
      env: {
        VSCODE_SVELTE_TARGET: "win32-x64"
      }
    }),
    { targets: ["win32-x64"] }
  );
  assert.deepEqual(
    parseTargets({
      argv: ["--target", "linux-x64"],
      env: {
        VSCODE_SVELTE_TARGET: "win32-x64"
      }
    }),
    { targets: ["linux-x64"] }
  );
  assert.match(
    parseTargets({
      argv: ["--target", "beos-ppc"],
      env: {}
    }).problem ?? "",
    /beos-ppc.*linux-x64/u
  );
  assert.deepEqual(
    parseTargets({
      argv: [],
      env: {}
    }),
    { targets: [] }
  );
});

test("goes to the user's cache when Windows takes no path as long as the package's", async () => {
  const { archive, sha256 } = makeArchive("deep");
  const root = makePackage({
    name: path.join("deep", ...Array.from({ length: 5 }, () => "d".repeat(50))),
    sha256
  });
  const home = path.join(scratch, "home");
  const { status, message, folder } = await installBinaries({
    root,
    ...MACHINE,
    platform: "win32",
    target: TARGET,
    home,
    env: {
      [DIRECTORY_ENV]: archive
    }
  });
  assert.equal(status, "installed", message);
  assert.equal(folder, path.join(home, ".vscode-svelte", "bin", VERSION, TARGET));
  assert.equal(readFileSync(path.join(folder ?? "", "vscode-hot"), "utf8"), "binary");
});
