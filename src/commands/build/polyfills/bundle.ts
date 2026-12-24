// Bundles the framework's own polyfills for what they are added to, on the framework's own Vite
import type { Plugin } from "vite";

import { ModuleFormat } from "#commands/build/format.ts";
import { HOST_VITE_FOLDER, importHostVite } from "#shared/vite/own-vite.ts";

const ENTRY_PREFIX = "virtual:vscode-svelte/polyfills/";
/** The one entry of a script. */
const SCRIPT_ENTRY = "script";
/** The variable that a script leaves its exports in, if it has any. */
const MADE = "made";

/** What a bundle is compiled for, as a build's own settings have it. */
export type BuildTarget = string | readonly string[] | false;

/** What {@link bundlePolyfills} makes. */
interface Bundled {
  /** The source of each entry module by its name, which names the entry's file. */
  entries: Readonly<Record<string, string>>;
  format: ModuleFormat;
  target: BuildTarget;
}

/** Answers the entry modules, which are no files. */
function entriesPlugin(entries: Bundled["entries"]) {
  return {
    name: "vscode-svelte:polyfill-entries",
    resolveId: id => (id.startsWith(ENTRY_PREFIX) ? `\0${id}` : undefined),
    load: id => (id.startsWith("\0") ? entries[id.slice(1 + ENTRY_PREFIX.length)] : undefined)
  } satisfies Plugin;
}

/** The code of each file that the entries become, minified, by its name: `<entry>.js`, and what they load. */
export async function bundlePolyfills({ entries, format, target }: Bundled) {
  const vite = await importHostVite();
  const input = Object.fromEntries(Object.keys(entries).map(entry => [entry, ENTRY_PREFIX + entry]));
  const built = await vite.build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: "silent",
    root: HOST_VITE_FOLDER,
    plugins: [entriesPlugin(entries)],
    build: {
      write: false,
      minify: true,
      target: typeof target === "object" ? [...target] : target,
      // As a library, whose `import()` stays as it is
      lib: {
        entry: input,
        formats: [format],
        fileName: (_format, entry) => `${entry}.js`,
        name: MADE
      },
      rolldownOptions: {
        input,
        output: {
          // Vite leaves the spaces and comments of a library that is an ES module
          minify: true,
          strict: true
        }
      }
    }
  });
  const [result] = [built].flat();
  const output = result && "output" in result ? result.output : [];
  return new Map(output.flatMap(file => (file.type === "chunk" ? [[file.fileName, file.code.trim()] as const] : [])));
}

/** A module as one script that touches no name around it: an expression, of what the module exports if it exports. */
export async function scriptOf({ source, target }: { source: string; target: BuildTarget }) {
  const files = await bundlePolyfills({
    entries: {
      [SCRIPT_ENTRY]: source
    },
    format: ModuleFormat.IIFE,
    target
  });
  const code = files.get(`${SCRIPT_ENTRY}.js`) ?? "";
  // The directive that the code starts with holds inside the function
  return `(()=>{${code}${source.includes("export ") ? `return ${MADE}` : ""}})()`;
}
