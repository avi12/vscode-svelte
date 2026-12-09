// In a `dev` bundle of a notebook renderer only: what the manifest names is this shell, which runs the renderer from a
// bundle beside it and, once that differs, activates the new one and renders the shown outputs with it, in the
// notebook that is open
import { POLL_MILLISECONDS } from "./poll.ts";

/** What a renderer is given for one output; only `id` is read here. */
interface OutputItem {
  id: string;
}

/** What a renderer's `activate` returns. */
interface RendererApi {
  renderOutputItem(item: OutputItem, element: HTMLElement, signal?: AbortSignal): unknown;
  disposeOutputItem?(id?: string): void;
}

interface RendererModule {
  activate(context: unknown): RendererApi | Promise<RendererApi>;
}

/** Where the shell finds the renderer, from its own folder. */
export interface ShellParts {
  /** The renderer's bundle. */
  bundle: string;
  /** The file that says which version the bundle is. */
  versionFile: string;
  /** Loads a bundle's module; the default imports it. */
  load?: (url: string) => Promise<RendererModule>;
  /** Reads the version; the default fetches the version file. */
  read?: (url: string) => Promise<string>;
  /** Asks for `check` to run again later; the default is a timer. */
  later?: (check: () => Promise<void>) => void;
}

/** One output the notebook shows now. */
interface Shown {
  item: OutputItem;
  element: HTMLElement;
}

async function importModule(url: string) {
  const module: RendererModule = await import(/* @vite-ignore */ url);
  return module;
}

async function fetchVersion(url: string) {
  const response = await fetch(url, { cache: "no-store" });
  const { version } = Object(await response.json());
  return String(version);
}

function afterAWhile(check: () => Promise<void>) {
  setTimeout(check, POLL_MILLISECONDS);
}

/** Gives `take` the bundle's module now, and again each time the version file names another. */
export async function followBundle({
  parts: { bundle, versionFile, load = importModule, read = fetchVersion, later = afterAWhile },
  take
}: {
  parts: ShellParts;
  take: (module: RendererModule) => Promise<void>;
}) {
  const here = import.meta.url;
  function urlOf(file: string) {
    return new URL(file, here).href;
  }
  function latest() {
    return read(urlOf(`${versionFile}?t=${Date.now()}`));
  }
  async function start(version: string) {
    await take(await load(urlOf(`${bundle}?v=${version}`)));
  }

  let running = await latest();
  await start(running);

  async function check() {
    try {
      const next = await latest();
      if (next !== running) {
        // Taken even if it fails, so a broken version is tried once and the running one stays
        running = next;
        await start(next);
      }
    } catch (error) {
      console.error("The new version of the renderer was not taken", error);
    }

    later(check);
  }
  later(check);
}

/** The `activate` of a renderer that takes each new version of its bundle. */
export function hotRenderer(parts: ShellParts) {
  return async function activate(context: unknown) {
    let api: RendererApi | undefined;
    const shown = new Map<string, Shown>();

    /** In a child of its own, so a new version starts on an element nothing has touched. */
    async function renderOutputItem(...[item, element, signal]: Parameters<RendererApi["renderOutputItem"]>) {
      shown.set(item.id, {
        item,
        element
      });
      const host = element.ownerDocument.createElement("div");
      element.replaceChildren(host);
      await api?.renderOutputItem(item, host, signal);
    }

    await followBundle({
      parts,
      async take(module) {
        const replacement = await module.activate(context);
        const previous = api;
        api = replacement;

        if (!previous) {
          return;
        }

        previous.disposeOutputItem?.();
        await Promise.all([...shown.values()].map(({ item, element }) => renderOutputItem(item, element)));
      }
    });

    return {
      renderOutputItem,
      disposeOutputItem(id?: string) {
        if (id === undefined) {
          shown.clear();
        } else {
          shown.delete(id);
        }

        api?.disposeOutputItem?.(id);
      }
    } satisfies RendererApi;
  };
}
