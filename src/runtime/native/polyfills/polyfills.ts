// Gives the extension's code under `dev` the JavaScript that the engine lacks, as `build` puts it into a bundle: what is
// small as the engine would have it, before any module runs, and what is large to the module that names it. A host
// shares its globals with every extension in it, so nothing that exists is replaced

import { usesBareName } from "#runtime/native/modules/preambles/bare-names.ts";
import { processWide } from "#runtime/shared/process-wide.ts";

import { FLOAT16_ARRAY, SMALL_POLYFILLS, TEMPORAL, TEMPORAL_CHROME } from "./scripts.generated.ts";

/** The global by which modules reach the large ones. */
const LARGE_REGISTRY = "vscodeSvelteLargeScripts";
/** The script that gives each global that is large, and what else is made of it. */
const LARGE = {
  Temporal: TEMPORAL,
  Float16Array: FLOAT16_ARRAY
};
const LARGE_NAMES = ["Temporal", "Float16Array"] as const;
const INSTANT = /\btoTemporalInstant\b/u;

/** `Function`, by which a script becomes one: neither host's loader takes text. */
const { constructor: ScriptFunction } = Object.getPrototypeOf(() => {});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** What a large one's script gave. It runs once in this process, so there is one class of each. */
function largeOne(name: keyof typeof LARGE) {
  const kept = processWide({
    key: LARGE_REGISTRY,
    is: isRecord,
    create: () => Object.create(null)
  });
  kept[name] ??= new ScriptFunction(`return ${LARGE[name]}`)();
  return Object(kept[name]);
}

/** Whether the engine lacks a global. Asked each time, as another extension may have added it. */
function isLacked(name: string) {
  return !(name in globalThis);
}

/** Adds every small API that the engine lacks. */
export function installPolyfills() {
  new ScriptFunction(SMALL_POLYFILLS)();
}

/** What goes before a module's code, on its first line: the large ones that it names and the engine lacks. */
export function largeGlobalsPreamble(code: string) {
  const isInstantDue = isLacked("Temporal") && INSTANT.test(code);
  if (isInstantDue) {
    largeOne("Temporal").installInstant();
  }

  const names = LARGE_NAMES.filter(
    name =>
      isLacked(name) &&
      usesBareName({
        code,
        name
      })
  );
  for (const name of names) {
    largeOne(name);
  }

  return names.map(name => `const ${name}=globalThis.${LARGE_REGISTRY}.${name}.${name};`).join("");
}

/**
 * The script by which a page has all of it before anything of its own runs. Its globals are nobody else's, so `Temporal`
 * is one, unless the window's Chromium, which the desktop's extension host is of too, has it.
 */
export function pagePolyfills() {
  const chrome = globalThis.process?.versions?.["chrome"] ?? "";
  const hasTemporal = Number.parseInt(chrome, 10) >= TEMPORAL_CHROME;
  return `${SMALL_POLYFILLS};${hasTemporal ? "" : `if(!("Temporal" in globalThis))${TEMPORAL}.installInPage();`}`;
}
