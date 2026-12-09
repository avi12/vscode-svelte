// @ts-check
// What the plugins' compiler makes for the pages alone: stylesheets through preprocessors and PostCSS, a `?worker`
// bundled, and a virtual stylesheet made of every source
"use strict";
const { existsSync } = require("node:fs");
const { readdir, readFile } = require("node:fs/promises");
const path = require("node:path");

/** The stylesheets Vite's preprocessors and PostCSS compile. */
const STYLESHEET = /\.(?:css|less|sass|scss|styl|stylus|pcss|postcss|sss)$/u;
/** The sources whose contents a plugin may make a virtual stylesheet of, and the folders that hold none. */
const SCANNED = /\.(?:svelte|html|m?[jt]sx?|mdx)$/u;
const UNSCANNED = new Set(["node_modules", "out", "dist"]);

/** The sources under a folder, installed and built ones left out. @param {string} folder @returns {Promise<string[]>} */
async function sourcesUnder(folder) {
  const entries = await readdir(folder, { withFileTypes: true });
  const found = await Promise.all(
    entries.map(entry => {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        const isSkipped = entry.name.startsWith(".") || UNSCANNED.has(entry.name);
        return isSkipped ? [] : sourcesUnder(file);
      }

      return SCANNED.test(entry.name) ? [file.replaceAll("\\", "/")] : [];
    })
  );
  return found.flat();
}

/** Whether a module's id is a stylesheet's, as it is rather than asked something of. @param {string} id */
function isStylesheet(id) {
  return !id.includes("?") && STYLESHEET.test(id);
}

/**
 * @param {object} parts
 * @param {typeof import("vite")} parts.vite
 * @param {import("vite").ResolvedConfig} parts.config
 * @param {import("vite").DevEnvironment["pluginContainer"]} parts.container
 * @param {string | undefined} parts.configFile
 * @param {string} parts.sourceRoot The folder whose sources a virtual stylesheet is made of.
 * @param {(file: string) => void} parts.record Takes a file the module at hand is made from.
 */
function createPageModules({ vite, config, container, configFile, sourceRoot, record }) {
  /**
   * Shows the plugins every source, and takes each as an input. A stylesheet that is no file, such as UnoCSS's, is
   * made of what its plugin has transformed, which in Vite is what the page runs.
   */
  async function scanSources() {
    for (const file of await sourcesUnder(sourceRoot)) {
      record(file);
      await container.transform(await readFile(file, "utf8"), file).catch(() => {
        // Its own module says why it does not compile
      });
    }
  }

  /** The worker bundled to one script, started from a `blob:` URL as the server's origin is not the page's. */
  async function worker(/** @type {{ file: string, parameters: URLSearchParams }} */ { file, parameters }) {
    const built = await vite.build({
      root: config.root,
      configFile: configFile ?? false,
      mode: "development",
      logLevel: "silent",
      define: {
        "process.env.NODE_ENV": JSON.stringify("development")
      },
      build: {
        write: false,
        minify: false,
        sourcemap: "inline",
        lib: {
          entry: file,
          formats: ["iife"],
          name: "worker"
        }
      }
    });
    const [result] = /** @type {import("vite").Rolldown.RolldownOutput[]} */ ([built].flat());
    const chunk = result?.output[0];
    if (!chunk) {
      throw new Error(`${file} bundled to nothing`);
    }

    for (const input of chunk.moduleIds.filter((/** @type {string} */ id) => existsSync(id))) {
      record(input);
    }

    const url = `const url = URL.createObjectURL(new Blob([${JSON.stringify(chunk.code)}], { type: "text/javascript" }));`;
    const kind = parameters.has("sharedworker") ? "SharedWorker" : "Worker";
    const made = parameters.has("url")
      ? "export default url;"
      : `export default function (options) { return new ${kind}(url, { name: options?.name }); }`;
    return `${url}\n${made}`;
  }

  /**
   * A stylesheet's code: the plugins first, then preprocessors and PostCSS. `null` for one all leave as it is.
   * @param {{ id: string, text: string, isGiven: boolean }} parts
   */
  async function stylesheet({ id, text, isGiven }) {
    const [file = "", query = ""] = id.split("?");
    const { code } = await container.transform(text, id);
    const made = await vite.preprocessCSS(code, file, config);
    for (const dependency of made.deps ?? []) {
      record(dependency);
    }

    if (new URLSearchParams(query).has("inline")) {
      return `export default ${JSON.stringify(made.code)};`;
    }

    const isUntouched = !isGiven && made.code === text && !made.deps?.size;
    return isUntouched ? null : made.code;
  }

  /**
   * What only the pages are given: a worker or a stylesheet; `undefined` for any other module.
   * @param {{ id: string, text: string, isGiven: boolean }} parts
   */
  async function module({ id, text, isGiven }) {
    const [file = "", query = ""] = id.split("?");
    const parameters = new URLSearchParams(query);
    const isWorker = parameters.has("worker") || parameters.has("sharedworker");
    if (isWorker) {
      return worker({
        file,
        parameters
      });
    }

    const isStyled = STYLESHEET.test(file) && (query === "" || parameters.has("inline"));
    return isStyled
      ? stylesheet({
          id,
          text,
          isGiven
        })
      : undefined;
  }

  return {
    module,
    scanSources
  };
}

module.exports = {
  createPageModules,
  isStylesheet,
  STYLESHEET
};
