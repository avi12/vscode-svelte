// What keeps Vite from ever reloading a page: every page entry and every module that mounts accepts its own update and
// runs again in the page as it is, Vite's client runs the entry anew where it would reload, and a page that
// `vscode-web` served until now is handed over
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { EnvironmentModuleGraph, Plugin } from "vite";

/** The custom event that says a public file changed. */
export const PUBLIC_EVENT = "vscode-svelte:public";

const VIRTUAL = "virtual:vscode-svelte/";
const RESOLVED = "\0";
/** The modules of `browser/`, which pages import by virtual names. */
const BROWSER_MODULES = ["page", "mounts"];
const CLIENT_FILE = "/dist/client/client.mjs";
const RERUN = "globalThis.vscodeSvelteRerun()";
/** Where Vite's client reloads after a lost server came back. */
const LOST_SERVER = /await waitForSuccessfulPing\(url\.href\);\s*location\.reload\(\);/u;
const RECONNECT = `await waitForSuccessfulPing(url.href); await transport.connect(createHMRHandler(handleMessage)); ${RERUN};`;
const RELOAD = /\blocation\.reload\(\)/gu;
/** `import { a, mount as b } from "svelte"`, whose names are the first group. */
const SVELTE_IMPORT = /import\s*\{([^}]*)\}\s*from\s*(["'])svelte\2;?/u;
const MOUNT_NAME = /^mount(?:\s+as\s+([\w$]+))?$/u;
const WEB_HOT_EVENTS = "/@web-hot/events";
const WEB_HOT_MESSAGE = "/@web-hot/message";
const STREAMING = 200;
const NO_CONTENT = 204;

/** Vite's client with every reload made a run of the entry in the page as it is. */
export function patchedClient(code: string) {
  return code.replace(LOST_SERVER, RECONNECT).replaceAll(RELOAD, RERUN);
}

/** A module that mounts, with a `mount` that remembers, made its own boundary; `undefined` for any other. */
export function remounting(code: string) {
  const [statement, written] = SVELTE_IMPORT.exec(code) ?? [];
  if (statement === undefined || written === undefined) {
    return undefined;
  }

  const names = written
    .split(",")
    .map(name => name.trim())
    .filter(Boolean);
  const mount = names.find(name => MOUNT_NAME.test(name));
  if (mount === undefined) {
    return undefined;
  }

  const local = MOUNT_NAME.exec(mount)?.[1] ?? "mount";
  const others = names.filter(name => name !== mount);
  const kept = others.length > 0 ? `import { ${others.join(", ")} } from "svelte";` : "";
  const replacement = `${kept}import { createMounts } from "${VIRTUAL}mounts";const { mount: ${local}, dispose: __vscodeSvelteDispose } = createMounts();`;
  const accept =
    "\nif (import.meta.hot) { import.meta.hot.accept(); import.meta.hot.dispose(__vscodeSvelteDispose); }\n";
  return `${code.replace(statement, () => replacement)}${accept}`;
}

/** A page's entry: it brings the page runtime, and accepts its own update. */
function asEntry(code: string) {
  const mounting = remounting(code);
  const body =
    mounting ??
    `${code}\nimport { disposeApp } from "${VIRTUAL}page";\nif (import.meta.hot) { import.meta.hot.accept(); import.meta.hot.dispose(disposeApp); }\n`;
  // On one line with the module's first, so source map lines still hold
  return `import "${VIRTUAL}page";${body}`;
}

/** The websocket token, kept between runs: an open page's client still knows it after the server started anew. */
function keptToken(root: string) {
  const file = path.join(root, "node_modules", ".vite", "vscode-svelte-pages-token");
  try {
    return readFileSync(file, "utf8");
  } catch {
    const token = randomUUID();
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, token);
    return token;
  }
}

/** The method of Vite's module graph its import analysis makes the imported modules through; not in its types. */
const ENSURE_ENTRY = "_ensureEntryFromUrl";
type InternalModuleGraph = EnvironmentModuleGraph &
  Partial<Record<typeof ENSURE_ENTRY, EnvironmentModuleGraph["ensureEntryFromUrl"]>>;

/**
 * Gives every source module this server's own URL. A run of the entry after the server started anew would otherwise
 * find the old modules still evaluated, with the settings of before.
 */
function stampModules(graph: InternalModuleGraph) {
  const startedAt = Date.now();
  const ensure = graph[ENSURE_ENTRY]?.bind(graph);
  if (!ensure) {
    return;
  }

  graph[ENSURE_ENTRY] = async (...parts) => {
    const module = await ensure(...parts);
    const isSource = module.file !== null && !module.file.includes("/node_modules/");
    if (isSource) {
      module.lastHMRTimestamp ||= startedAt;
    }

    return module;
  };
}

/** The plugin for the pages in `folder`, whose entries are `entries` from it. */
export function swapWithoutReload({ root, folder, entries }: { root: string; folder: string; entries: string[] }) {
  const pagesFolder = `${folder.replaceAll("\\", "/")}/`;
  const entryFiles = new Set(entries.map(entry => `${pagesFolder}${entry}`));
  return {
    name: "vscode-svelte:swap-without-reload",
    configResolved(resolved) {
      Object.assign(resolved, { webSocketToken: keptToken(root) });
    },
    resolveId(id) {
      return BROWSER_MODULES.some(name => id === `${VIRTUAL}${name}`) ? `${RESOLVED}${id}` : undefined;
    },
    load(id) {
      const name = BROWSER_MODULES.find(found => id === `${RESOLVED}${VIRTUAL}${found}`);
      return name === undefined ? undefined : readFileSync(new URL(`./browser/${name}.js`, import.meta.url), "utf8");
    },
    transform(code, id) {
      const [file = ""] = id.split("?");
      if (file.endsWith(CLIENT_FILE)) {
        return patchedClient(code);
      }

      if (entryFiles.has(file)) {
        return asEntry(code);
      }

      const isOwnScript = /\.[cm]?[jt]sx?$/u.test(file) && !file.includes("/node_modules/");
      return isOwnScript ? remounting(code) : undefined;
    },
    configureServer(server) {
      stampModules(server.environments.client.moduleGraph);
      // A page `vscode-web` served keeps asking it for events: its client is told to run the entry from here
      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url ?? "/", "http://localhost");
        if (url.pathname === WEB_HOT_MESSAGE) {
          response.writeHead(NO_CONTENT).end();
          return;
        }

        if (url.pathname !== WEB_HOT_EVENTS) {
          next();
          return;
        }

        const hello = {
          type: "hello",
          instance: "vite",
          page: 0,
          entry: `/${url.searchParams.get("path")?.replace(/^\//u, "")}?t=${Date.now()}`
        };
        response.writeHead(STREAMING, {
          "Content-Type": "text/event-stream",
          "Access-Control-Allow-Origin": request.headers.origin ?? "*"
        });
        response.write(`data: ${JSON.stringify(hello)}\n\n`);
      });
    }
  } satisfies Plugin;
}
