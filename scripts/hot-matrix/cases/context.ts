// What a case changes and looks at: the fixtures' files, the extension host, the workbench and the webviews
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import type { DevTools } from "#matrix/lib/cdp.ts";
import type { Ask } from "#matrix/lib/probe.ts";
import { until } from "#matrix/lib/wait.ts";

import type { RequestServer } from "./server.ts";

/** One kind of change made while the extension runs, and what shows that the affected part took it. */
export interface Case {
  change: string;
  /** Whether every entrypoint is meant to start anew, such as for a change of how modules resolve. */
  isRestartingAll?: boolean;
  run(context: Context): Promise<void>;
}

/** The way to a value in a manifest, from its root. */
export type Path = (string | number)[];

/** The object or list `path` leads to. */
function containerAt({ manifest, path }: { manifest: object; path: Path }) {
  let found: unknown = manifest;
  for (const key of path) {
    found = Object(found)[key];
  }

  if (typeof found !== "object" || found === null) {
    throw new Error(`the manifest holds nothing at ${path.join(".")}`);
  }

  return found;
}

function listAt(parts: { manifest: object; path: Path }) {
  const found = containerAt(parts);
  if (!Array.isArray(found)) {
    throw new Error(`the manifest holds no list at ${parts.path.join(".")}`);
  }

  return found;
}

/** The files of one extension under development. */
export function folder(root: string) {
  function file(name: string) {
    return path.join(root, name);
  }
  async function write({ name, text }: { name: string; text: string }) {
    await mkdir(path.dirname(file(name)), { recursive: true });
    await writeFile(file(name), text);
  }

  async function changeManifest(change: (manifest: object) => unknown) {
    const manifest: object = Object(JSON.parse(await readFile(file("package.json"), "utf8")));
    change(manifest);
    await write({
      name: "package.json",
      text: `${JSON.stringify(manifest, null, 2)}
`
    });
  }

  return {
    root,
    write,
    read: (name: string) => readFile(file(name), "utf8"),
    /** Replaces `from`, which the file must hold, with `to`. */
    async edit({ name, from, to }: { name: string; from: string; to: string }) {
      const text = await readFile(file(name), "utf8");
      if (!text.includes(from)) {
        throw new Error(`${name} does not hold ${from}`);
      }

      await write({
        name,
        text: text.replace(from, to)
      });
    },
    /** Sets a value of the manifest, as an editor would. */
    set({ path: keys, value }: { path: Path; value: unknown }) {
      return changeManifest(manifest => {
        const container = containerAt({
          manifest,
          path: keys.slice(0, -1)
        });
        Object.assign(container, { [keys.at(-1) ?? ""]: value });
      });
    },
    /** Adds an entry to a list of the manifest. */
    push({ path: keys, value }: { path: Path; value: unknown }) {
      return changeManifest(manifest =>
        listAt({
          manifest,
          path: keys
        }).push(value)
      );
    },
    /** Removes the last entry of a list of the manifest. */
    pop(keys: Path) {
      return changeManifest(manifest =>
        listAt({
          manifest,
          path: keys
        }).pop()
      );
    },
    rename: ({ from, to }: { from: string; to: string }) => rename(file(from), file(to)),
    /** Removes one file. */
    remove: (name: string) => rm(file(name))
  };
}

/** What every case works with. */
export function context({
  fixture,
  theme,
  ask,
  tools,
  said,
  log,
  server
}: {
  fixture: string;
  theme: string;
  ask: Ask;
  tools: DevTools;
  said: () => string;
  log: () => Promise<string>;
  server: RequestServer;
}) {
  /** Reads until the answer holds `expected`. */
  function holds({ read, expected }: { read: () => Promise<unknown>; expected: string }) {
    return until({
      read,
      isMet: seen => JSON.stringify(seen)?.includes(expected) === true
    });
  }

  return {
    fixture: folder(fixture),
    theme: folder(theme),
    ask,
    tools,
    said,
    /** What the loader wrote to its output channel. */
    log,
    /** The local server the requests go to. */
    server,
    /** Waits until the extension host answers `code` with something that holds `expected`. */
    host: ({ code, expected }: { code: string; expected: string }) =>
      holds({
        read: () => ask(code),
        expected
      }),
    /** The same of an expression in the workbench's page. */
    workbench: ({ code, expected }: { code: string; expected: string }) =>
      holds({
        read: () => tools.workbench(code),
        expected
      }),
    /** The same of an expression in a device page, shown in the integrated browser. */
    device: ({ code, expected }: { code: string; expected: string }) =>
      holds({
        read: () => tools.browsers(code),
        expected
      }),
    /** The same of any webview's document, `page`. */
    webview: ({ code, expected }: { code: string; expected: string }) =>
      holds({
        read: () => tools.webviews(code),
        expected
      })
  };
}

export type Context = ReturnType<typeof context>;
