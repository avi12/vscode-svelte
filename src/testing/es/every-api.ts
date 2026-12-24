// One module that uses every API of the catalog of polyfills, for the tests of each path code takes to an engine

/** What each API answers, by an expression of it. Written to JSON, as the other side of a realm reads it. */
const USES = [
  ["new Map([['a', 1]]).getOrInsert('b', 2)", 2],
  ["new Map().getOrInsertComputed('key', key => key + '!')", "key!"],
  ["new WeakMap().getOrInsert({}, 3)", 3],
  ["new WeakMap().getOrInsertComputed({}, () => 4)", 4],
  ["[...Iterator.concat([1], new Set([2]))]", [1, 2]],
  ["[...Iterator.zip([[1, 2], ['a', 'b']])].flat()", [1, "a", 2, "b"]],
  ["[...Iterator.zipKeyed({ one: [1] })]", [{ one: 1 }]],
  ["new Set([1, 2]).values().join('-')", "1-2"],
  ["new Set([1, 2]).values().includes(2)", true],
  ["[...new Set([1, 2, 3]).values().chunks(2)]", [[1, 2], [3]]],
  [
    "[...new Set([1, 2, 3]).values().windows(2)]",
    [
      [1, 2],
      [2, 3]
    ]
  ],
  ["Math.sumPrecise([1e20, 0.1, -1e20])", 0.1],
  ["Math.f16round(1.1)", 1.099_609_375],
  [
    "(view => { view.setFloat16(0, 1.1); return view.getFloat16(0); })(new DataView(new ArrayBuffer(2)))",
    1.099_609_375
  ],
  ["Uint8Array.fromBase64('AQID').toBase64({ omitPadding: true })", "AQID"],
  ["new Uint8Array(3).setFromBase64('AQID').written", 3],
  ["Uint8Array.fromHex('0aff').toHex()", "0aff"],
  ["new Uint8Array(2).setFromHex('0aff').written", 2],
  ["RegExp.escape('a.b')", String.raw`\x61\.b`],
  ["Promise.try(() => 1) instanceof Promise", true],
  ["[Error.isError(new TypeError()), Error.isError({ message: '' })]", [true, false]],
  ["Atomics.pause() === undefined", true],
  ["typeof Symbol.dispose + typeof Symbol.asyncDispose", "symbolsymbol"],
  ["typeof [].values()[Symbol.dispose]", "function"],
  ["typeof (async function* () {})()[Symbol.asyncDispose]", "function"],
  ["new SuppressedError(1, 2, 'both').message", "both"],
  [
    "(stack => { let log = 'held'; stack.defer(() => { log = 'disposed'; }); stack.dispose(); return log; })(new DisposableStack())",
    "disposed"
  ],
  ["new AsyncDisposableStack().disposed", false],
  ["Temporal.PlainDate.from('2026-12-24').add({ days: 8 }).toString()", "2027-01-01"],
  ["new Date(0).toTemporalInstant().epochMilliseconds", 0],
  ["new Date(0).toTemporalInstant() instanceof Temporal.Instant", true],
  ["new Float16Array([1.1])[0]", 1.099_609_375]
] as const;

/** A module whose `result` is what each API answered, as JSON. */
export const EVERY_API = `export const result = JSON.stringify([\n  ${USES.map(([use]) => use).join(",\n  ")}\n]);\n`;

/** What it answers. */
export const EVERY_ANSWER = JSON.stringify(USES.map(([, answer]) => answer));
