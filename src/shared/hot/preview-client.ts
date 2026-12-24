// In a `dev` bundle of a Markdown preview script only: runs a new version of the script, and takes new styles, in the
// preview that is open. The preview's policy lets a script load scripts with its nonce and make no requests, so the
// versions are asked for as a script
import { POLL_MILLISECONDS } from "./poll.ts";

/** The tag this bundle runs by, which the page names only until the script first awaits. A build has no document. */
const RUN_BY = globalThis.document?.currentScript;

/** The name the version file and every run of a script find the registry by. */
export const PREVIEW_REGISTRY = "vscodeSveltePreview";

/** The versions of a script's bundle and its stylesheet, as its version file announces them. */
interface PreviewVersions {
  script: string;
  style: string;
}

interface Running {
  dispose: unknown;
  script: string;
  /** Unknown until first announced. */
  style: string | undefined;
}

interface Registry {
  running: Map<string, Running>;
  announce(name: string, versions: PreviewVersions): void;
}

/** The URL and nonce the first script was loaded with. */
interface Loader {
  src: string;
  nonce: string;
}

function inject({ src, nonce }: Loader) {
  const script = document.createElement("script");
  script.nonce = nonce;
  script.src = src;
  script.addEventListener("load", () => script.remove());
  script.addEventListener("error", () => script.remove());
  document.head.append(script);
}

function restyle({ name, version }: { name: string; version: string }) {
  for (const link of document.querySelectorAll<HTMLLinkElement>(`link[href*="${name}.css"]`)) {
    const url = new URL(link.href);
    url.searchParams.set("v", version);
    link.href = url.href;
  }
}

function createRegistry(loader: Loader) {
  const running = new Map<string, Running>();

  return {
    running,
    announce(name, { script, style }) {
      const current = running.get(name);
      if (current === undefined) {
        return;
      }

      const isRestyled = current.style !== undefined && current.style !== style;
      if (isRestyled) {
        restyle({
          name,
          version: style
        });
      }

      current.style = style;

      if (current.script !== script) {
        // Set first, so the next answer does not load it again while it loads
        current.script = script;
        inject({
          src: new URL(`${name}.js?v=${script}`, loader.src).href,
          nonce: loader.nonce
        });
      }
    }
  } satisfies Registry;
}

function registry() {
  const found: Registry | undefined = Object(globalThis)[PREVIEW_REGISTRY];
  return found;
}

/** Ends what the running version of the script `name` set up, before the next one runs. */
export function retire(name: string) {
  const dispose = registry()?.running.get(name)?.dispose;
  if (typeof dispose !== "function") {
    return;
  }

  try {
    dispose();
  } catch (error) {
    console.error(`The preview script ${name} failed to dispose`, error);
  }
}

/** Takes the script that just ran as the running version of `name`, and watches for the next. */
export function follow({ name, version, dispose }: { name: string; version: string; dispose: unknown }) {
  if (!(RUN_BY instanceof HTMLScriptElement)) {
    return;
  }

  const loader = {
    src: RUN_BY.src,
    nonce: RUN_BY.nonce ?? ""
  };
  const known = registry() ?? createRegistry(loader);
  Object.assign(globalThis, { [PREVIEW_REGISTRY]: known });

  const before = known.running.get(name);
  known.running.set(name, {
    dispose,
    script: version,
    style: before?.style
  });

  if (before !== undefined) {
    return;
  }

  function poll() {
    inject({
      src: new URL(`${name}.version.js?t=${Date.now()}`, loader.src).href,
      nonce: loader.nonce
    });
    setTimeout(poll, POLL_MILLISECONDS);
  }
  poll();
}
