import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";

import { sourceAliases, SourceSide } from "./source-packages.ts";

function write({ root, file, content }: { root: string; file: string; content: string }) {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
}

/** An extension with a component library, a library of icons it needs, a plain one and a TypeScript one. */
function extension(context: TestContext) {
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), "installed-sources-")));
  const files = {
    "package.json": JSON.stringify({
      dependencies: {
        "@ui/kit": "1",
        plain: "1",
        typed: "1"
      }
    }),
    "node_modules/@ui/kit/package.json": JSON.stringify({
      exports: {
        ".": {
          svelte: "./dist/index.js"
        },
        "./parts/*": {
          svelte: "./dist/*.svelte"
        }
      },
      dependencies: {
        icons: "1"
      }
    }),
    "node_modules/@ui/kit/dist/index.js": "",
    "node_modules/@ui/kit/dist/Button.svelte": "<button></button>",
    "node_modules/icons/package.json": JSON.stringify({ svelte: "./Icon.svelte" }),
    "node_modules/icons/Icon.svelte": "<svg></svg>",
    "node_modules/plain/package.json": JSON.stringify({ main: "index.js" }),
    "node_modules/typed/package.json": JSON.stringify({
      exports: {
        "./entry": {
          default: "./entry.ts"
        }
      }
    }),
    "node_modules/typed/entry.ts": "export {};"
  };
  for (const [file, content] of Object.entries(files)) {
    write({
      root,
      file,
      content
    });
  }
  const mirrors = new Set<string>();
  context.after(() => {
    for (const folder of [root, ...mirrors]) {
      rmSync(folder, {
        recursive: true,
        force: true
      });
    }
  });

  function aliases(side: (typeof SourceSide)[keyof typeof SourceSide]) {
    const found = new Map(
      sourceAliases({
        root,
        side
      })
    );
    // `<mirrors>/<name>/package`, the folder alias of each
    for (const [find, folder] of found) {
      if (path.basename(folder) === "package") {
        mirrors.add(path.resolve(folder, "../.."));
      }

      assert.ok(!folder.split(path.sep).includes("node_modules"), find);
    }

    return found;
  }

  return {
    root,
    aliases
  };
}

test("the pages compile the libraries that ship components, and those they need", context => {
  const found = extension(context).aliases(SourceSide.PAGES);
  assert.deepEqual([...found.keys()], ["@ui/kit$", "@ui/kit/parts/Button$", "@ui/kit", "icons$", "icons"]);
  assert.ok(existsSync(found.get("@ui/kit/parts/Button$") ?? ""));
});

test("the host modules compile only the packages that ship TypeScript", context => {
  const found = extension(context).aliases(SourceSide.HOST);
  assert.deepEqual([...found.keys()], ["typed/entry$", "typed"]);
});

test("an upgrade reaches the mirror, files that are gone included", context => {
  const { root, aliases } = extension(context);
  const copy = aliases(SourceSide.PAGES).get("icons") ?? "";
  write({
    root,
    file: "node_modules/icons/New.svelte",
    content: "<b></b>"
  });
  rmSync(path.join(root, "node_modules/icons/Icon.svelte"));
  aliases(SourceSide.PAGES);
  assert.ok(existsSync(path.join(copy, "New.svelte")));
  assert.ok(!existsSync(path.join(copy, "Icon.svelte")));
});
