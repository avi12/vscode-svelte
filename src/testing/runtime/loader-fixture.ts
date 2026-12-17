import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { ENTRYPOINTS_FOLDER, RUNTIME_FOLDER } from "#shared/protocol.ts";
import { installRuntime } from "#testing/runtime/compiled-runtime.ts";

/** What the fixture's host modules and its `vscode` stub record, on a global both sides reach. */
export interface FixtureState {
  events: string[];
  evaluations: Record<string, number>;
  output: Record<string, string[]>;
  vscodeSeen: unknown;
  /** The `vscode.window` the dependency's own require got. */
  dependencySeen: unknown;
  secretsSeen: unknown;
  /** The registered commands by their identifier. */
  commands: Record<string, () => void>;
  /** What the play command waits for before it reads the leaf's version, when a test sets it. */
  gate?: Promise<unknown>;
  /** The leaf's version the play command read once it was let go. */
  played?: number;
  /** Where the host modules read the pages to be served. */
  originSeen: unknown;
  /** The language feature providers registered now, by the feature's name; a disposed one leaves. */
  providers?: Record<string, unknown[]>;
}

export const STATE_GLOBAL = "loaderTest";
export const ORIGIN_GLOBAL = "loaderTestOrigin";
export const OUTPUT_CHANNEL_NAME = "vscode-svelte";
/** What the fixture's entrypoint registers; VS Code, as the stub, refuses it twice. */
export const PLAY_COMMAND = "thread.play";
const VSCODE_STUB = `const state = globalThis.${STATE_GLOBAL};
class Disposable {
  constructor(callOnDispose) { this.callOnDispose = callOnDispose; }
  static from(...disposables) { return new Disposable(() => disposables.forEach(disposable => disposable.dispose())); }
  dispose() { this.callOnDispose?.(); this.callOnDispose = undefined; }
}
function createOutputChannel(name) {
  const lines = (state.output[name] ??= []);
  return { name, append: text => lines.push(text), appendLine: line => lines.push(line), replace() {}, clear() {}, show() {}, hide() {}, dispose() {} };
}
exports.Disposable = Disposable;
exports.window = { createOutputChannel, registerWebviewViewProvider: () => new Disposable(), showInformationMessage: async () => undefined };
function registerCommand(id, callback) {
  if (state.commands[id]) throw new Error(\`command '\${id}' already exists\`);
  state.commands[id] = callback;
  return new Disposable(() => delete state.commands[id]);
}
function registerProvider(feature) {
  return (_selector, provider) => {
    const registered = (state.providers ??= {});
    (registered[feature] ??= []).push(provider);
    return new Disposable(() => { registered[feature] = registered[feature].filter(other => other !== provider); });
  };
}
exports.languages = { registerHoverProvider: registerProvider("hover"), registerCompletionItemProvider: registerProvider("completion") };
exports.commands = { registerCommand, executeCommand: async () => undefined };
`;

/** A dependency Node runs itself, requiring `vscode` as a language client does. */
const DEPENDENCY_SOURCE = `exports.window = () => require("vscode").window;`;
const DEPENDENCY_MANIFEST = JSON.stringify({
  name: "dependency",
  main: "index.js"
});

const ENTRY_SOURCE = `import * as vscode from "vscode";
import { version, throwsOnActivate, throwsOnDeactivate } from "./leaf.ts";
import { otherValue } from "@/lib/other.ts";
import dependency from "dependency";
const state = Reflect.get(globalThis, "${STATE_GLOBAL}");
state.evaluations.entry += 1;
export function start(context: { subscriptions: { dispose(): void }[]; secrets?: unknown }) {
  state.vscodeSeen = vscode.window;
  state.dependencySeen = dependency.window();
  state.secretsSeen = context.secrets;
  state.originSeen = loaderTestOrigin;
  state.events.push(\`activate \${version}\`);
  context.subscriptions.push({ dispose: () => state.events.push(\`dispose \${version}\`) });
  context.subscriptions.push(vscode.commands.registerCommand("${PLAY_COMMAND}", async () => { await state.gate; state.played = version; }));
  if (throwsOnActivate) throw new Error(\`activate \${version} \${otherValue}\`);
}
export function stop() {
  state.events.push(\`deactivate \${version}\`);
  if (throwsOnDeactivate) throw new Error(\`deactivate \${version}\`);
}
`;

/** The host entrypoint around the module under test, in the entrypoints folder. */
const ENTRYPOINT_SOURCE = `import { start, stop } from "../lib/extension.ts";
export default { kind: "extension", activate: start, deactivate: stop };
`;

/** A module that counts its evaluations under `name`. */
export function countingModule({ name, exports }: { name: string; exports: string }) {
  return `Reflect.get(globalThis, "${STATE_GLOBAL}").evaluations.${name} += 1;\n${exports}\n`;
}

/** One version of the leaf module, and whether the generation it is part of throws. */
interface Leaf {
  version: number;
  shouldThrowOnActivate?: boolean;
  shouldThrowOnDeactivate?: boolean;
}

/** The leaf module's source. */
export function leafSource({ version, shouldThrowOnActivate = false, shouldThrowOnDeactivate = false }: Leaf) {
  return countingModule({
    name: "leaf",
    exports: `export const version = ${version};
export const throwsOnActivate = ${shouldThrowOnActivate};
export const throwsOnDeactivate = ${shouldThrowOnDeactivate};`
  });
}

/** An installed extension without a Vite of its own: a `vscode` stub, the runtime beside its entry, and host modules. */
export function createFixture() {
  const folder = realpathSync.native(mkdtempSync(path.join(tmpdir(), "vscode-svelte-loader-")));
  for (const subfolder of ["node_modules/vscode", "node_modules/dependency", "lib", ENTRYPOINTS_FOLDER]) {
    mkdirSync(path.join(folder, subfolder), { recursive: true });
  }
  writeFileSync(path.join(folder, "node_modules/vscode/index.js"), VSCODE_STUB);
  installRuntime(path.join(folder, RUNTIME_FOLDER));
  writeFileSync(path.join(folder, "node_modules/dependency/package.json"), DEPENDENCY_MANIFEST);
  writeFileSync(path.join(folder, "node_modules/dependency/index.js"), DEPENDENCY_SOURCE);

  function source(name: string) {
    return path.join(folder, "lib", name);
  }
  writeFileSync(path.join(folder, ENTRYPOINTS_FOLDER, "main.ts"), ENTRYPOINT_SOURCE);
  writeFileSync(source("extension.ts"), ENTRY_SOURCE);
  writeFileSync(source("leaf.ts"), leafSource({ version: 1 }));
  writeFileSync(
    source("other.ts"),
    countingModule({
      name: "other",
      exports: `export const otherValue = "other";`
    })
  );
  writeFileSync(
    source("unused.ts"),
    countingModule({
      name: "unused",
      exports: "export {};"
    })
  );
  return {
    folder,
    source
  };
}
