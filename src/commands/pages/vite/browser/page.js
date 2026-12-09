// What a page of the Vite server runs beside its own modules: the run of its entry that stands in for a reload,
// workers from a webview, and public files that changed
const SERVER = new URL(import.meta.url).origin;
const ENTRIES = `script[type="module"][src^="${SERVER}/"], script[type="module"][src^="/"]`;
const URL_ATTRIBUTES = ["src", "href", "poster", "data"];

/** What retires each module that mounted. */
export const retiring = new Set();

/** For an entry that mounts with no Svelte of its own: what it rendered goes with its element. */
export function disposeApp() {
  const app = document.getElementById("app");
  app?.replaceWith(app.cloneNode(false));
}

// A page `vscode-web` served until now leaves its stylesheets behind
for (const style of document.querySelectorAll("style[data-web-hot]")) {
  style.remove();
}

globalThis.vscodeSvelteRerun = async () => {
  if (retiring.size === 0) {
    disposeApp();
  }

  for (const retire of retiring) {
    retire();
  }

  // `define` reaches a served page as globals, which this module of Vite's sets
  await import(/* @vite-ignore */ `${SERVER}/@vite/env?t=${Date.now()}`);
  for (const script of document.querySelectorAll(ENTRIES)) {
    const url = new URL(script.src);
    const isOwn = url.pathname.startsWith("/@");
    if (!isOwn) {
      url.searchParams.set("t", String(Date.now()));
      await import(/* @vite-ignore */ url.href);
    }
  }
};

// A webview starts no worker of another origin; one from a `blob:` URL that imports it, it does
function startable(nativeWorker) {
  return class extends nativeWorker {
    constructor(script, options) {
      const url = new URL(script, location.href);
      const isForeign = url.origin === SERVER && location.origin !== SERVER;
      const source = isForeign ? `import ${JSON.stringify(url.href)};` : undefined;
      super(
        source === undefined ? script : URL.createObjectURL(new Blob([source], { type: "text/javascript" })),
        source === undefined
          ? options
          : {
              ...options,
              type: "module"
            }
      );
    }
  };
}

if (!globalThis.vscodeSvelteWorkers) {
  globalThis.vscodeSvelteWorkers = true;
  globalThis.Worker = startable(globalThis.Worker);

  if (globalThis.SharedWorker) {
    globalThis.SharedWorker = startable(globalThis.SharedWorker);
  }
}

if (import.meta.hot) {
  // Retiring is not for this module: it holds what the others registered
  import.meta.hot.accept(() => {});
  import.meta.hot.on("vscode-svelte:public", path => {
    for (const element of document.querySelectorAll("*")) {
      for (const name of URL_ATTRIBUTES) {
        const written = element.getAttribute(name);
        const url = written === null ? null : URL.parse(written, `${SERVER}/`);
        const isNamed = url?.origin === SERVER && decodeURIComponent(url.pathname) === `/${path}`;
        if (isNamed) {
          url.searchParams.set("vscode-svelte-fresh", String(Date.now()));
          element.setAttribute(name, url.href);
        }
      }
    }
  });
}
