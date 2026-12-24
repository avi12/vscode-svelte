// The rows of the catalog. `catalog.test.ts` holds each `chrome` against MDN's data and each `size` against a build
import { fileURLToPath } from "node:url";

/** Whose globals the code runs with. */
export const Realm = {
  /** An extension host, whose globals every extension in it shares: nothing there is ever replaced. */
  HOST: "host",
  /** A page or a worker of one, whose globals are its own. */
  PAGE: "page"
} as const;

/** One of {@link Realm}. */
export type Realm = (typeof Realm)[keyof typeof Realm];

/** What stands in for something that an engine lacks. */
interface StandIn {
  /** What it brings, each written as `Iterator.prototype.join`. */
  names: readonly string[];
  /** The first Chrome whose V8 has all of them, or `undefined` while none has. */
  chrome: number | undefined;
  /** The file that has it. */
  module: string;
  /** How many bytes it is on its own, minified. Several together share some of them. */
  size: number;
}

/** A stand-in that a bundle installs before any other code of it runs. Its module exports `install`. */
export interface Polyfill extends StandIn {
  /**
   * What finished code that uses it holds, every one of them. A minifier keeps the names of globals and of properties,
   * so only a name that is put together at run time is missed; `import "vscode-svelte/es"` is for that.
   */
  signs: readonly RegExp[];
  /** Set for the methods of iterators whose names much else has too: code without a lasting iterator uses none. */
  isIteratorMethod?: boolean;
  /** Set for what Node has in every supported VS Code, though its V8 lacks it. */
  isInNode?: boolean;
  /** The only realm it is for, if not for both. */
  realm?: Realm;
}

/** A stand-in for a global that a bundle takes by import, which leaves the global itself alone. */
export interface ImportedGlobal extends StandIn {
  /** The global, which is also what the module exports. */
  name: string;
  chrome: number;
  /** The only realm it is for, if not for both. */
  realm?: Realm;
}

/** What nothing stands in for. */
export interface Unavailable {
  names: readonly string[];
  /** The first Chrome whose V8 has all of them. */
  chrome: number;
  /** What finished code that uses it holds, every one of them. */
  signs: readonly RegExp[];
}

/** The packages that the large ones are made of, by the id of a module. */
export const POLYFILL_PACKAGE =
  /[\\/]node_modules[\\/](?:temporal-polyfill|temporal-utils|@petamoriken[\\/]float16)[\\/]/u;
/** The folder of the polyfills, as the id of a module has it. */
const FOLDER = fileURLToPath(new URL(".", import.meta.url)).replaceAll("\\", "/");

/** Whether a module, by its id, is of a polyfill. Its code names APIs that nobody may use. */
export function isPolyfillCode(id: string) {
  return POLYFILL_PACKAGE.test(id) || id.replaceAll("\\", "/").startsWith(FOLDER);
}

function fileOf(module: string) {
  return fileURLToPath(new URL(module, import.meta.url));
}

/**
 * The signs of a member whose name much else has too, for one of a global that nearly all code names. The code must
 * have the name, and the global either with that name right behind it or on its own, as when it is handed on under
 * another one. The checks that all code has of it, such as `instanceof RegExp`, are not that.
 */
function signsOfMember({ holder, member }: { holder: string; member: string }) {
  const access = String.raw`\s*(?:\??\.\s*)?(?:\[\s*["'\x60])?`;
  const other = String.raw`\s*(?:\(|\??\.|\[\s*["'\x60])|[\w$"'\x60]`;
  const before = String.raw`(?<!\b(?:instanceof|new|typeof)\s+|[\w$"'\x60])`;
  return [
    new RegExp(String.raw`\b(?:${member})\b`, "u"),
    new RegExp(String.raw`\b${holder}${access}(?:${member})\b|${before}${holder}(?!${other})`, "u")
  ];
}

/** The signs of code that disposes of something by one of the symbols: it has the symbol, or a stack that reads it. */
function signsOfDisposal(member: string) {
  const signs = signsOfMember({
    holder: "Symbol",
    member
  });
  return signs.map(({ source }) => new RegExp(String.raw`${source}|\b(?:Async)?DisposableStack\b`, "u"));
}

const ITERATOR = /\bIterator\b/u;
/** The first Chrome with `Temporal`. */
export const TEMPORAL_CHROME = 144;

/** Every polyfill, in the order that they are installed in. */
export const POLYFILLS: readonly Polyfill[] = [
  {
    names: [
      "Map.prototype.getOrInsert",
      "Map.prototype.getOrInsertComputed",
      "WeakMap.prototype.getOrInsert",
      "WeakMap.prototype.getOrInsertComputed"
    ],
    chrome: 145,
    module: fileOf("./collections/upsert.ts"),
    size: 850,
    signs: [/\bgetOrInsert(?:Computed)?\b/u]
  },
  {
    names: ["Iterator.concat"],
    chrome: 146,
    module: fileOf("./iterators/concat.ts"),
    size: 1240,
    signs: [ITERATOR, /\bconcat\b/u]
  },
  {
    names: ["Iterator.zip", "Iterator.zipKeyed"],
    chrome: 153,
    module: fileOf("./iterators/zip.ts"),
    size: 4000,
    signs: [ITERATOR, /\bzip(?:Keyed)?\b/u]
  },
  {
    names: ["Iterator.prototype.join"],
    chrome: 153,
    module: fileOf("./iterators/join.ts"),
    size: 1320,
    signs: [/\bjoin\b/u],
    isIteratorMethod: true
  },
  {
    names: ["Iterator.prototype.includes"],
    chrome: 154,
    module: fileOf("./iterators/includes.ts"),
    size: 1540,
    signs: [/\bincludes\b/u],
    isIteratorMethod: true
  },
  {
    names: ["Iterator.prototype.chunks", "Iterator.prototype.windows"],
    chrome: undefined,
    module: fileOf("./iterators/chunks.ts"),
    size: 2230,
    signs: [/\b(?:chunks|windows)\b/u],
    isIteratorMethod: true
  },
  {
    names: ["Math.sumPrecise"],
    chrome: 147,
    module: fileOf("./numbers/sum-precise.ts"),
    size: 1310,
    signs: [/\bsumPrecise\b/u]
  },
  {
    names: ["Math.f16round", "DataView.prototype.getFloat16", "DataView.prototype.setFloat16"],
    chrome: 135,
    module: fileOf("./numbers/float16.ts"),
    size: 1090,
    signs: [/\b(?:f16round|[gs]etFloat16)\b/u]
  },
  {
    names: ["Uint8Array.fromBase64", "Uint8Array.prototype.setFromBase64", "Uint8Array.prototype.toBase64"],
    chrome: 140,
    module: fileOf("./binary/base64.ts"),
    size: 4390,
    signs: [/\b(?:from|setFrom|to)Base64\b/u]
  },
  {
    names: ["Uint8Array.fromHex", "Uint8Array.prototype.setFromHex", "Uint8Array.prototype.toHex"],
    chrome: 140,
    module: fileOf("./binary/hex.ts"),
    size: 2000,
    signs: [/\b(?:from|setFrom|to)Hex\b/u]
  },
  {
    names: ["RegExp.escape"],
    chrome: 136,
    module: fileOf("./functions/regexp-escape.ts"),
    size: 830,
    signs: signsOfMember({
      holder: "RegExp",
      member: "escape"
    })
  },
  {
    names: ["Promise.try"],
    chrome: 128,
    module: fileOf("./functions/promise-try.ts"),
    size: 550,
    // As a property only, since every `try` statement has the word
    signs: [/\bPromise\b/u, /\.\s*try\b|["'`]try["'`]|\btry\s*:/u]
  },
  {
    names: ["Error.isError"],
    chrome: 134,
    module: fileOf("./functions/is-error.ts"),
    size: 760,
    signs: [/\bisError\b/u]
  },
  {
    names: ["Atomics.pause"],
    chrome: 133,
    module: fileOf("./functions/atomics-pause.ts"),
    size: 460,
    signs: [/\bAtomics\b/u, /\bpause\b/u]
  },
  {
    names: ["Symbol.dispose", "Symbol.asyncDispose"],
    chrome: 127,
    module: fileOf("./disposal/symbols.ts"),
    size: 150,
    signs: signsOfMember({
      holder: "Symbol",
      member: "asyncDispose|dispose"
    }),
    isInNode: true
  },
  {
    names: ["Iterator.prototype[Symbol.dispose]"],
    chrome: 134,
    module: fileOf("./disposal/iterators.ts"),
    size: 330,
    signs: signsOfDisposal("dispose"),
    isIteratorMethod: true
  },
  {
    names: ["AsyncIterator.prototype[Symbol.asyncDispose]"],
    chrome: 134,
    module: fileOf("./disposal/async-iterators.ts"),
    size: 480,
    // Without an asynchronous iterator none needs it: an async generator makes one, an object has one under the symbol,
    // and these modules of Node give some
    signs: [
      ...signsOfDisposal("asyncDispose"),
      /\basync(?:\s+function)?\s*\*|\basyncIterator\b|["'`](?:node:)?(?:events|fs|fs\/promises|readline|readline\/promises|stream|timers\/promises)["'`]/u
    ]
  },
  {
    names: ["SuppressedError"],
    chrome: 134,
    module: fileOf("./disposal/suppressed-error.ts"),
    size: 910,
    signs: [/\bSuppressedError\b/u]
  },
  {
    names: ["DisposableStack"],
    chrome: 134,
    module: fileOf("./disposal/disposable-stack.ts"),
    size: 2800,
    signs: [/\bDisposableStack\b/u]
  },
  {
    names: ["AsyncDisposableStack"],
    chrome: 134,
    module: fileOf("./disposal/async-disposable-stack.ts"),
    size: 3360,
    signs: [/\bAsyncDisposableStack\b/u]
  },
  {
    names: ["Date.prototype.toTemporalInstant"],
    chrome: TEMPORAL_CHROME,
    module: fileOf("./temporal/date.ts"),
    size: 65_000,
    signs: [/\btoTemporalInstant\b/u],
    realm: Realm.HOST
  },
  {
    names: ["Temporal", "Date.prototype.toTemporalInstant"],
    chrome: TEMPORAL_CHROME,
    module: fileOf("./temporal/page.ts"),
    size: 70_300,
    signs: [/\b(?:Temporal|toTemporalInstant)\b/u],
    realm: Realm.PAGE
  }
];

/** Every global that is taken by import. */
export const IMPORTED_GLOBALS: readonly ImportedGlobal[] = [
  {
    name: "Temporal",
    names: ["Temporal"],
    chrome: TEMPORAL_CHROME,
    module: fileOf("./temporal/value.ts"),
    size: 65_000,
    realm: Realm.HOST
  },
  {
    name: "Float16Array",
    names: ["Float16Array"],
    chrome: 135,
    module: fileOf("./numbers/float16-array.ts"),
    size: 11_300
  }
];

/** What an engine of a supported VS Code may lack and a bundle cannot bring: each needs the language data of the engine. */
export const UNAVAILABLE: readonly Unavailable[] = [
  {
    names: ["Intl.DurationFormat"],
    chrome: 129,
    signs: [/\bDurationFormat\b/u]
  },
  {
    names: [
      "Intl.Locale.prototype.getCalendars",
      "Intl.Locale.prototype.getCollations",
      "Intl.Locale.prototype.getHourCycles",
      "Intl.Locale.prototype.getNumberingSystems",
      "Intl.Locale.prototype.getTextInfo",
      "Intl.Locale.prototype.getTimeZones",
      "Intl.Locale.prototype.getWeekInfo"
    ],
    chrome: 130,
    signs: [
      /\bIntl\b/u,
      /\bLocale\b/u,
      /\bget(?:Calendars|Collations|HourCycles|NumberingSystems|TextInfo|TimeZones|WeekInfo)\b/u
    ]
  }
];
