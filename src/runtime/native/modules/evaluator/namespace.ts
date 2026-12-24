// The exports of one version of a module, which read as an ECMAScript module's namespace object does

/** The server's mark of an installed package's file, followed by its file URL. */
export const EXTERNAL_PREFIX = "external:";

/** What a module exports, by name; each is read as it is asked for, so a binding stays live. */
export type Namespace = Record<string, unknown>;

/** Why a module does not export a name. */
export const Absence = {
  /** Nothing of that name. */
  MISSING: "missing",
  /** Two `export *` give different ones, which leaves the module with neither. */
  AMBIGUOUS: "ambiguous"
} as const;

function isNamespace(value: unknown): value is Namespace {
  return typeof value === "object" && value !== null;
}

/**
 * Whether two modules mean one binding by a name, as when both export it from a third. What says so is its value, as
 * where a name was exported from is not known here; one that has none yet, in an import cycle, is taken for the same.
 */
function isSameExport({ one, other, name }: { one: Namespace; other: Namespace; name: string }) {
  try {
    return Object.is(one[name], other[name]);
  } catch {
    return true;
  }
}

/** How far the exports of a module are known. An `export *` of one that still runs gets the names it has not got yet. */
interface Progress {
  hasRun: boolean;
  /** Whether no name can be added any more, so that the object is final. */
  isFinal: boolean;
  /** The modules it has an `export *` of. */
  sources: Set<Progress>;
  /** What the modules with an `export *` of it do with a name that it gets. */
  followers: Map<Progress, (name: string) => void>;
  finish(): void;
}

const progresses: WeakMap<Namespace, Progress> = new WeakMap();

/** Whether a module and all that it has an `export *` of ran, each looked at once, as these may form a cycle. */
function isKnown(progress: Progress) {
  const seen = new Set([progress]);
  for (const each of seen) {
    if (!each.hasRun) {
      return false;
    }

    for (const source of each.sources) {
      seen.add(source);
    }
  }
  return true;
}

/** Makes final what became known when a module ran: itself, and the modules that waited for its names. */
function finishKnown(progress: Progress) {
  const reached = new Set([progress]);
  for (const each of reached) {
    if (each.isFinal || !isKnown(each)) {
      continue;
    }

    each.isFinal = true;
    each.finish();
    for (const follower of each.followers.keys()) {
      reached.add(follower);
    }
    each.followers.clear();
  }
}

/**
 * The namespace of a module that is about to run.
 *
 * @example
 * const namespace = createNamespace();
 * namespace.define({ name: "a", get: () => a });
 * namespace.complete();
 */
export function createNamespace() {
  const exports: Namespace = Object.create(null);
  Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
  /** Whose export each name of an `export *` is. */
  const starred: Map<string, Namespace> = new Map();
  const ambiguous: Set<string> = new Set();
  const progress: Progress = {
    hasRun: false,
    isFinal: false,
    sources: new Set(),
    followers: new Map(),
    finish
  };
  progresses.set(exports, progress);

  /** The names go in order, and no other can be added. */
  function finish() {
    const names = Object.keys(exports);
    const sorted = names.toSorted();
    const isInOrder = names.every((name, index) => name === sorted[index]);
    if (!isInOrder) {
      const descriptors = Object.getOwnPropertyDescriptors(exports);
      for (const name of sorted) {
        delete exports[name];
        Object.defineProperty(exports, name, descriptors[name] ?? {});
      }
    }

    Object.preventExtensions(exports);
  }

  function add({ name, get }: { name: string; get: () => unknown }) {
    // Not final: a swap points what an older version exports at the newer one's (`host/forward-exports.ts`)
    Object.defineProperty(exports, name, {
      enumerable: true,
      configurable: true,
      get
    });
    for (const follow of progress.followers.values()) {
      follow(name);
    }
  }

  function addStarred({ name, namespace }: { name: string; namespace: Namespace }) {
    const isTaken = name === "default" || ambiguous.has(name);
    if (isTaken) {
      return;
    }

    if (!(name in exports)) {
      starred.set(name, namespace);
      add({
        name,
        get: () => namespace[name]
      });
      return;
    }

    const known = starred.get(name);
    const isConflicting =
      known !== undefined &&
      !isSameExport({
        one: known,
        other: namespace,
        name
      });
    if (isConflicting) {
      ambiguous.add(name);
      delete exports[name];
    }
  }

  return {
    exports,
    define(own: { name: string; get: () => unknown }) {
      starred.delete(own.name);
      add(own);
    },
    /** `export * from`: what a module exports itself wins, and a name two others give differently is none at all. */
    exportAll(namespace: unknown) {
      if (!isNamespace(namespace)) {
        return;
      }

      for (const name of Object.keys(namespace)) {
        addStarred({
          name,
          namespace
        });
      }
      const source = progresses.get(namespace);
      const isGrowing = source !== undefined && source !== progress && !source.isFinal;
      if (isGrowing) {
        progress.sources.add(source);
        source.followers.set(progress, name =>
          addStarred({
            name,
            namespace
          })
        );
      }
    },
    /** The module ran, so what it exports is known, but for an `export *` of one that still runs, in a cycle. */
    complete() {
      progress.hasRun = true;
      finishKnown(progress);
    },
    /** Why the module does not export `name`; nothing when it does, or may once the modules of its cycle ran. */
    absenceOf(name: string) {
      const canStillCome = [...progress.sources].some(source => !source.isFinal);
      if (name in exports) {
        return undefined;
      }

      if (ambiguous.has(name)) {
        return Absence.AMBIGUOUS;
      }

      return canStillCome ? undefined : Absence.MISSING;
    }
  };
}

/** A module's exports, and what tells why it lacks one. */
export type Exporter = Pick<ReturnType<typeof createNamespace>, "exports" | "absenceOf">;

/** What an importer that names an export the module does not have is told, as an ES module would be. */
export function assertExports({
  names,
  exporter,
  id,
  importer
}: {
  names: string[];
  exporter: Exporter;
  id: string;
  importer: string;
}) {
  for (const name of names) {
    const absence = exporter.absenceOf(name);
    if (absence === Absence.AMBIGUOUS) {
      throw new SyntaxError(
        `${importer} imports "${name}" of ${id}, where two "export *" give a different one, so it exports neither`
      );
    }

    if (absence === Absence.MISSING) {
      throw new SyntaxError(
        `${importer} imports "${name}" of ${id}, which does not export it; a type is imported with "import type"`
      );
    }
  }
}

/**
 * What an import of `names` gets of a module that Node loaded. Node finds the names of a CommonJS module by reading it,
 * and one it cannot find is a member of the default export, as in `build`.
 * @throws {SyntaxError} When an ES module of a package does not export a name.
 */
export function namesOfPackage({
  namespace,
  names,
  attributes,
  specifier,
  importer
}: {
  namespace: unknown;
  names: string[];
  attributes: Readonly<Record<string, unknown>>;
  specifier: string;
  importer: string;
}) {
  if (!isNamespace(namespace)) {
    return namespace;
  }

  const missing = names.filter(name => !(name in namespace));
  if (missing.length === 0) {
    return namespace;
  }

  const hasMembers = "default" in namespace && Object.keys(attributes).length === 0;
  if (hasMembers) {
    const members: Namespace = Object.create(namespace);
    for (const name of missing) {
      Object.defineProperty(members, name, {
        get: () => Object(namespace["default"])[name]
      });
    }
    return members;
  }

  // What a builtin of an older Node lacks is for the importer to check
  const isOfPackage = specifier.startsWith(EXTERNAL_PREFIX);
  if (isOfPackage) {
    assertExports({
      names: missing,
      exporter: {
        exports: namespace,
        absenceOf: () => Absence.MISSING
      },
      id: specifier.slice(EXTERNAL_PREFIX.length),
      importer
    });
  }

  return namespace;
}
