// Bundles the framework's own polyfills for what they are added to, on the framework's own Vite
import type { Plugin } from "vite";

import { ModuleFormat } from "#commands/build/format.ts";
import { POLYFILLS } from "#es/polyfills.ts";
import { HOST_VITE_FOLDER, importHostVite } from "#shared/vite/own-vite.ts";

import { noticeOf } from "./notices.ts";

const ENTRY_PREFIX = "virtual:vscode-svelte/polyfills/";
/** The one entry of a script. */
const SCRIPT_ENTRY = "script";
/** The variable that a script leaves its exports in, if it has any. */
const MADE = "made";

/** What a bundle is compiled for, as a build's own settings have it. */
export type BuildTarget = string | readonly string[] | false;

/** The values that nothing can shadow at the top level of a script, and the object that all the others are read from. */
const UNSHADOWED = new Set(["Infinity", "NaN", "globalThis", "undefined"]);

/**
 * Has code read each global off `globalThis`. A script goes ahead of a chunk, in the scope of its top level, where a
 * class of the chunk may be called `Iterator` or a variable `WeakMap`: by its bare name the script would get that one.
 */
function globalsOffTheirObject() {
  // The Node of a build may lack what a polyfill adds and another one reads
  const added = POLYFILLS.flatMap(({ names }) => names.flatMap(name => name.split(".").slice(0, 1)));
  const names = new Set([...Object.getOwnPropertyNames(globalThis), ...added]).difference(UNSHADOWED);
  return Object.fromEntries(Array.from(names, name => [name, `globalThis.${name}`]));
}

/** What {@link bundlePolyfills} makes. */
interface Bundled {
  /** The source of each entry module by its name, which names the entry's file. */
  entries: Readonly<Record<string, string>>;
  format: ModuleFormat;
  target: BuildTarget;
  /** What names stand for, as the `define` of a bundler has them. */
  define?: Readonly<Record<string, string>>;
}

/** Answers the entry modules, which are no files. */
function entriesPlugin(entries: Bundled["entries"]) {
  return {
    name: "vscode-svelte:polyfill-entries",
    resolveId: id => (id.startsWith(ENTRY_PREFIX) ? `\0${id}` : undefined),
    load: id => (id.startsWith("\0") ? entries[id.slice(1 + ENTRY_PREFIX.length)] : undefined)
  } satisfies Plugin;
}

/** A file of them. */
interface PolyfillFile {
  code: string;
  /** The licences that go with its code, as a comment. */
  notice: string;
}

/** Each file that the entries become, minified, by its name: `<entry>.js`, and what they load. */
export async function bundlePolyfills({ entries, format, target, define = {} }: Bundled) {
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
        transform: {
          define
        },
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
  const files = new Map<string, PolyfillFile>();
  for (const file of output) {
    if (file.type === "chunk") {
      files.set(file.fileName, {
        code: file.code.trim(),
        notice: noticeOf(file.moduleIds)
      });
    }
  }
  return files;
}

/** What {@link scriptOf} makes a script of. */
interface ScriptSource {
  source: string;
  target: BuildTarget;
}

/** A module as one script that touches no name around it: an expression, of what the module exports if it exports. */
export async function scriptOf(module: ScriptSource) {
  const { code } = await scriptFileOf(module);
  return code;
}

/** The same with its licences. */
export async function scriptFileOf({ source, target }: ScriptSource) {
  const files = await bundlePolyfills({
    entries: {
      [SCRIPT_ENTRY]: source
    },
    format: ModuleFormat.IIFE,
    target,
    define: globalsOffTheirObject()
  });
  const { code = "", notice = "" } = files.get(`${SCRIPT_ENTRY}.js`) ?? {};
  return {
    // The directive that the code starts with holds inside the function
    code: `(()=>{${code}${source.includes("export ") ? `return ${MADE}` : ""}})()`,
    notice
  } satisfies PolyfillFile;
}
