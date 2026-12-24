// Answers what a bundle needs so that it can use the JavaScript of ES2027 on the oldest engine it supports. An engine
// is given as the Chrome that shipped its V8, as `oldestEnginesOf` does: `nodeV8` for the Node extension host and
// `chromium` for a page. For a browser other than Chrome, which MDN dates apart, `ANY_ENGINE` takes everything; what
// the browser has stays as it is
import { mayHoldIterator } from "./iterator-reach.ts";
import type { ImportedGlobal, Polyfill, Realm } from "./polyfills.ts";
import { IMPORTED_GLOBALS, POLYFILLS } from "./polyfills.ts";

export { Realm } from "./polyfills.ts";
export type { Polyfill } from "./polyfills.ts";

/** An engine that nothing is known of. */
export const ANY_ENGINE = 0;

/** Where a bundle runs. */
interface Target {
  /** The oldest engine, as a Chrome version. */
  engine: number;
  realm: Realm;
}

/** Whether a target needs a stand-in, by what is known without looking at the code. */
function isLacked({ standIn, engine, realm }: Target & { standIn: ImportedGlobal | Polyfill }) {
  const { chrome = Infinity } = standIn;
  return chrome > engine && (standIn.realm ?? realm) === realm;
}

/**
 * The polyfills that finished code needs. Give it every chunk that runs in one realm: one of them may make the iterator
 * that another one joins.
 */
export function polyfillsFor({ code, engine, realm }: Target & { code: string | readonly string[] }) {
  const chunks = [code].flat();
  const candidates = POLYFILLS.filter(
    standIn =>
      isLacked({
        standIn,
        engine,
        realm
      }) && standIn.signs.every(sign => chunks.some(chunk => sign.test(chunk)))
  );
  const isIteratorDue = candidates.some(({ isIteratorMethod }) => isIteratorMethod);
  const hasIterator = isIteratorDue && chunks.some(mayHoldIterator);
  return candidates.filter(({ isIteratorMethod: isMethod = false }) => !isMethod || hasIterator);
}

/**
 * The globals that a bundle for the target takes by import. A bundler that is told so (`transform.inject` of rolldown)
 * adds one only where the code names it, so no code is looked at here.
 */
export function importedGlobalsFor({ engine, realm }: Target) {
  return IMPORTED_GLOBALS.filter(standIn =>
    isLacked({
      standIn,
      engine,
      realm
    })
  );
}

/** The source of a module that installs the polyfills. It must run before any other code of the bundle. */
export function installerOf(polyfills: readonly Polyfill[]) {
  return polyfills
    .flatMap(({ module, isAsync = false }, i) => [
      `import { install as install${i} } from ${JSON.stringify(module)};`,
      `${isAsync ? "await " : ""}install${i}();`
    ])
    .join("\n");
}
