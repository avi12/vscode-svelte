// Answers what a bundle needs so that it can use the JavaScript of ES2027 on the oldest engine it supports. An engine
// is given as the Chrome that shipped its V8, as `oldestEnginesOf` does: `nodeV8` for the Node extension host and
// `chromium` for a page. For a browser other than Chrome, which MDN dates apart, `ANY_ENGINE` takes everything; what
// the browser has stays as it is
import { mayHoldIterator } from "./iterator-reach.ts";
import type { ImportedGlobal, Polyfill, Realm } from "./polyfills.ts";
import { IMPORTED_GLOBALS, POLYFILLS, UNAVAILABLE } from "./polyfills.ts";

export { Realm } from "./polyfills.ts";
export type { Polyfill } from "./polyfills.ts";

/** An engine that nothing is known of. */
export const ANY_ENGINE = 0;

/** Where a bundle runs. */
interface Target {
  /** The oldest engine, as a Chrome version. */
  engine: number;
  realm: Realm;
  /** Whether that engine is Node's, which has more than its V8. */
  isNode?: boolean;
}

/** Whether a target needs a stand-in, by what is known without looking at the code. */
function isLacked({ standIn, engine, realm }: Target & { standIn: ImportedGlobal | Polyfill }) {
  const { chrome = Infinity } = standIn;
  return chrome > engine && (standIn.realm ?? realm) === realm;
}

/** What {@link polyfillsFor} looks through. */
interface Finished extends Target {
  /** Every chunk that runs in one realm: one of them may make the iterator that another one joins. */
  code: string | readonly string[];
  /** The same code in the parts it was made of, which are quicker to look through for iterators. */
  modules?: readonly string[];
}

/** The polyfills that finished code needs. */
export function polyfillsFor({ code, modules, engine, realm, isNode = false }: Finished) {
  const chunks = [code].flat();
  const candidates = POLYFILLS.filter(
    standIn =>
      !(isNode && standIn.isInNode) &&
      isLacked({
        standIn,
        engine,
        realm
      }) && standIn.signs.every(sign => chunks.some(chunk => sign.test(chunk)))
  );
  const isIteratorDue = candidates.some(({ isIteratorMethod }) => isIteratorMethod);
  const hasIterator = isIteratorDue && (modules ?? chunks).some(mayHoldIterator);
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

/** The same globals, those of them that finished code of the target names, for a bundler that was told of none. */
export function importedGlobalsIn({ code, ...target }: Target & { code: string }) {
  return importedGlobalsFor(target).filter(({ name }) =>
    new RegExp(String.raw`(?<![\w$."'\x60])${name}\b`, "u").test(code)
  );
}

/** What finished code uses that the engine lacks and no polyfill brings. */
export function unavailableIn({ code, engine }: Omit<Target, "realm"> & { code: string }) {
  return UNAVAILABLE.filter(({ chrome, signs }) => chrome > engine && signs.every(sign => sign.test(code)));
}

/** Those of the names, each written as `Iterator.prototype.join`, whose last part the code has. */
export function namesIn({ names, code }: { names: readonly string[]; code: string }) {
  return names.filter(name => {
    const [member = name] = name.split(/\W+/u).filter(Boolean).slice(-1);
    return new RegExp(String.raw`\b${member}\b`, "u").test(code);
  });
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
