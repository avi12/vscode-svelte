// Tells whether code holds an iterator that a method of `Iterator.prototype` could be called on. `join` and `includes`
// are names of arrays too, so nearly every bundle has them; what few have is an iterator that lives on after the
// expression that made it. One is made by a generator, by one of the methods named here or by `Iterator`, and when a
// loop, a spread or a reader such as `Array.from` ends each of them where it is made, no `join` can ever get one.
import { createRequire } from "node:module";

import type { ESTree } from "vite";

import type { Vite } from "#shared/vite/own-vite.ts";

/** The methods of the language, the web and Node that give an iterator with the methods of `Iterator.prototype`. */
const SOURCES = new Set(["[iterator]", "[matchAll]", "entries", "iterate", "keys", "matchAll", "values"]);
/** The methods of an iterator that give the next one. */
const PASSING = new Set(["drop", "filter", "flatMap", "map", "take"]);
/** Those that give something else, so that it goes no further. */
const ENDING = new Set(["every", "find", "forEach", "next", "reduce", "return", "some", "toArray"]);
/** The functions that read their first argument to its end. */
const READERS = new Set([
  "Array.from",
  "Map.groupBy",
  "Math.sumPrecise",
  "Object.fromEntries",
  "Object.groupBy",
  "Promise.all",
  "Promise.allSettled",
  "Promise.any",
  "Promise.race"
]);
const READING_CLASSES = new Set(["Map", "Set", "WeakMap", "WeakSet"]);
/** How a method that was read as a value is called on an object after all. */
const BORROWING = new Set(["apply", "bind", "call"]);

/** The names of {@link SOURCES} as code has them where it is no data: called, borrowed, or read off a prototype. */
const SOURCE_NAME = "(?:entries|iterate|keys|matchAll|values)";
const PROTOTYPE = String.raw`\bprototype\s*`;
/** One of these is in all code that makes an iterator. Most modules have none, and need not be parsed. */
const MAKER = new RegExp(
  [
    String.raw`\bIterator\b`,
    // Read, not the name of a method that makes an object iterable
    String.raw`\bSymbol\s*\.\s*(?:iterator|matchAll)\b(?!\s*\]\s*\([^)]*\)\s*\{)`,
    // A generator, as a function and as a method
    String.raw`(?<!\basync\s+)\bfunction\s*\*`,
    String.raw`(?:[{};,]|\*\/|\bstatic\b)(?:\s|\/\/[^\n]*\n)*\*\s*(?!\[\s*Symbol\s*\.\s*iterator\b)(?:\[|["'\x60]|#?[\w$]+\s*\()`,
    String.raw`(?<!\bObject\s*\.\s*)\b${SOURCE_NAME}\b["'\x60]?\s*\]?\s*(?:\?\.\s*)?(?:\(|\.\s*(?:apply|bind|call)\b)`,
    String.raw`${PROTOTYPE}(?:\.|\[\s*["'\x60])\s*${SOURCE_NAME}\b|\}\s*=[^;]*${PROTOTYPE}`
  ].join("|"),
  "u"
);
/** The usual way to read one: a loop, a spread or `Array.from` takes all that a call without more behind it gives. */
const READ_AT_ONCE = new RegExp(
  String.raw`(?:\.{3}|\bof\s+|\bArray\.from\()[\w$.#]+\.${SOURCE_NAME}\([\w$.]*\)(?!\s*[.?[(])`,
  "gu"
);

const SYMBOL = "Symbol";
const ITERATOR = "Iterator";
/** Its `keys`, `values` and `entries` give arrays. */
const OBJECT = "Object";
const MODULE_NAME = "bundle.js";

/** A pattern that puts the properties of an object into variables, new ones or not. */
type ObjectTarget = ESTree.ObjectAssignmentTarget | ESTree.ObjectPattern;

/** A method, or one part of an object or of an object pattern. */
interface Keyed {
  computed: boolean;
  key: ESTree.Node;
  value: ESTree.Node | null;
}

/** The name of a node that is one. */
function nameOf(node: ESTree.Node) {
  return node.type === "Identifier" ? node.name : undefined;
}

/** The text of a node that is nothing else; a minifier writes strings as template literals. */
function textOf(node: ESTree.Node) {
  switch (node.type) {
    case "Literal":
      return String(node.value);
    case "TemplateLiteral":
      // A key with a value put into it is not known from the code
      return node.quasis.length > 1 ? undefined : node.quasis[0]?.value.raw;
    default:
      return undefined;
  }
}

/** The key that a node in brackets stands for, the name of a symbol in brackets itself. */
function computedKeyOf(node: ESTree.Node) {
  const isSymbol = node.type === "MemberExpression" && nameOf(node.object) === SYMBOL;
  return isSymbol ? `[${nameOf(node.property)}]` : textOf(node);
}

/** The key that a member expression reads. */
function keyOf({ computed: isComputed, property }: ESTree.MemberExpression) {
  return isComputed ? computedKeyOf(property) : nameOf(property);
}

/** The key of a member, as it is written where the member is defined or taken out. */
function keyOfProperty({ computed: isComputed, key }: Pick<Keyed, "computed" | "key">) {
  return isComputed ? computedKeyOf(key) : nameOf(key);
}

/**
 * Whether a key that is read, without a call, can only be one of the methods. Data often has the names of these, such
 * as the `values` of a schema, but not under a symbol and not on a prototype.
 */
function isMethodName({ key = "", isPrototype }: { key: string | undefined; isPrototype: boolean }) {
  return SOURCES.has(key) && (isPrototype || key.startsWith("["));
}

/** What a node reads from an object, if it does. */
function memberIn(node: ESTree.Node) {
  if (node.type !== "MemberExpression") {
    return undefined;
  }

  return {
    object: node.object,
    key: keyOf(node) ?? ""
  };
}

/** Follows the iterators of one program from the outside in, so whoever takes a value is seen before the value. */
class Reach {
  /** The nodes whose value goes no further when it is an iterator. */
  readonly #ended = new WeakSet<ESTree.Node>();
  /** The members that are called or written to, so that no method is read as a value there. */
  readonly #calledOrWritten = new WeakSet<ESTree.Node>();
  /** The methods that make an object iterable: whoever asks one for an iterator by its symbol is seen there. */
  readonly #iterability = new WeakSet<ESTree.Node>();
  isReached = false;

  /** The value of the node is read to its end. */
  end(node: ESTree.Node | null | undefined) {
    if (node) {
      this.#ended.add(node);
    }
  }

  /** The value of the first node is that of the second one, unless something else ends it. */
  pass({ from, to }: { from: ESTree.Node; to: ESTree.Node }) {
    if (this.#ended.has(from)) {
      this.#ended.add(to);
    }
  }

  /** A value is put into a variable, into a member or, by a pattern, into several of them. */
  store({ target, value }: { target: ESTree.Node; value: ESTree.Node | null }) {
    this.#calledOrWritten.add(target);

    if (target.type === "ArrayPattern") {
      this.end(value);
    }

    if (target.type === "ObjectPattern") {
      const isPrototype = value?.type === "MemberExpression" && keyOf(value) === "prototype";
      this.unpack({
        pattern: target,
        isPrototype
      });
    }
  }

  /** Some properties of an object are read at once. */
  unpack({ pattern, isPrototype }: { pattern: ObjectTarget; isPrototype: boolean }) {
    const keys = pattern.properties.map(part => (part.type === "Property" ? keyOfProperty(part) : undefined));
    this.isReached ||= keys.some(key =>
      isMethodName({
        key,
        isPrototype
      })
    );
  }

  /** An object or a class gets a member. */
  define(member: Keyed) {
    if (member.value && keyOfProperty(member) === "[iterator]") {
      this.#iterability.add(member.value);
    }
  }

  make(node: ESTree.Function) {
    this.isReached ||= node.generator && !node.async && !this.#iterability.has(node);
  }

  call(node: ESTree.CallExpression) {
    const { callee, arguments: parameters } = node;
    this.#calledOrWritten.add(callee);
    const member = memberIn(callee);
    if (member === undefined) {
      return;
    }

    const { object, key } = member;
    if (ENDING.has(key)) {
      this.end(object);
    }

    if (PASSING.has(key)) {
      this.pass({
        from: node,
        to: object
      });
    }

    if (READERS.has(`${nameOf(object)}.${key}`)) {
      this.end(parameters[0]);
    }

    const isSource = SOURCES.has(key) && nameOf(object) !== OBJECT;
    this.isReached ||= isSource && !this.#ended.has(node);
  }

  read(node: ESTree.MemberExpression) {
    const { object, key } = memberIn(node) ?? { key: "" };
    const isPrototype = object?.type === "MemberExpression" && keyOf(object) === "prototype";
    this.isReached ||=
      !this.#calledOrWritten.has(node) &&
      isMethodName({
        key,
        isPrototype
      });

    const isMethodUsed = object !== undefined && BORROWING.has(key);
    const inner = isMethodUsed ? memberIn(object) : undefined;
    this.isReached ||= inner !== undefined && SOURCES.has(inner.key) && nameOf(inner.object) !== OBJECT;
  }
}

/**
 * Whether an iterator in the code may live on where a method can be called on it. It is said to in every doubt but two:
 * a method that is read off an object as if it were data (`const { values } = map`), and an iterator that comes out of
 * code which is not in the bundle, such as another extension's, by a function with a name of its own.
 */
export function mayHoldIterator(code: string) {
  const canMakeOne = MAKER.test(code) && MAKER.test(code.replaceAll(READ_AT_ONCE, ""));
  if (!canMakeOne) {
    return false;
  }

  const vite: Vite = createRequire(import.meta.url)("vite");
  const { program, errors } = vite.parseSync(MODULE_NAME, code, {
    sourceType: "unambiguous",
    preserveParens: false
  });
  const reach = new Reach();
  function visitAssignment({ left, right }: ESTree.AssignmentExpression) {
    reach.store({
      target: left,
      value: right
    });
  }

  function visitDeclarator({ id, init }: ESTree.VariableDeclarator) {
    reach.store({
      target: id,
      value: init
    });
  }

  function visitChoice(node: ESTree.ConditionalExpression) {
    reach.pass({
      from: node,
      to: node.consequent
    });
    reach.pass({
      from: node,
      to: node.alternate
    });
  }

  function visitFallback(node: ESTree.LogicalExpression) {
    reach.pass({
      from: node,
      to: node.left
    });
    reach.pass({
      from: node,
      to: node.right
    });
  }

  function visitCall(node: ESTree.CallExpression) {
    reach.call(node);
  }

  function visitChain(node: ESTree.ChainExpression) {
    reach.pass({
      from: node,
      to: node.expression
    });
  }

  function visitFunction(node: ESTree.Function) {
    reach.make(node);
  }

  function visitProperty(node: Keyed) {
    reach.define(node);
  }

  function visitIdentifier({ name }: { name: string }) {
    reach.isReached ||= name === ITERATOR;
  }

  function visitLoop({ right }: ESTree.ForOfStatement) {
    reach.end(right);
  }

  function visitMember(node: ESTree.MemberExpression) {
    reach.read(node);
  }

  function visitNew({ callee, arguments: [first] }: ESTree.NewExpression) {
    if (READING_CLASSES.has(nameOf(callee) ?? "")) {
      reach.end(first);
    }
  }

  function visitPattern(pattern: ESTree.ObjectPattern) {
    reach.unpack({
      pattern,
      isPrototype: false
    });
  }

  function visitSpread({ argument }: ESTree.SpreadElement) {
    reach.end(argument);
  }

  new vite.Visitor({
    AssignmentExpression: visitAssignment,
    CallExpression: visitCall,
    ChainExpression: visitChain,
    ConditionalExpression: visitChoice,
    ForOfStatement: visitLoop,
    FunctionDeclaration: visitFunction,
    FunctionExpression: visitFunction,
    Identifier: visitIdentifier,
    LogicalExpression: visitFallback,
    MemberExpression: visitMember,
    MethodDefinition: visitProperty,
    NewExpression: visitNew,
    ObjectPattern: visitPattern,
    Property: visitProperty,
    SpreadElement: visitSpread,
    VariableDeclarator: visitDeclarator
  }).visit(program);
  return errors.length > 0 || reach.isReached;
}
