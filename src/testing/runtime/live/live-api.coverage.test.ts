// Every namespace function and event the typings declare, so a new API is covered as soon as the typings have it.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";

import typescript from "typescript";

import { createLiveApi } from "#runtime/live-api.cjs";
import { createFakeVscode } from "#testing/runtime/fake-vscode.ts";

/** What a function answers, as far as the live API cares. */
const ANSWER = Object.freeze({
  disposable: "disposable",
  eventSource: "eventSource",
  other: "other"
});
type Answer = (typeof ANSWER)[keyof typeof ANSWER];

interface Member {
  namespace: string;
  name: string;
  answer: Answer;
}

const TYPINGS = path.join(
  path.dirname(createRequire(import.meta.url).resolve("@types/vscode/package.json")),
  "index.d.ts"
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSource(value: unknown): value is { onDidHappen(): unknown } {
  return isRecord(value) && "onDidHappen" in value;
}

/** The functions and events of every namespace of the `vscode` module. */
function declaredMembers() {
  const program = typescript.createProgram([TYPINGS], {
    noEmit: true,
    types: []
  });
  const checker = program.getTypeChecker();
  const functions: Member[] = [];
  const events: Member[] = [];

  function isEvent(property: typescript.Symbol) {
    const [declaration] = property.declarations ?? [];
    const isTyped = declaration !== undefined && typescript.isPropertySignature(declaration);
    const isReadonlyProperty = isTyped || (declaration !== undefined && typescript.isPropertyDeclaration(declaration));
    return isReadonlyProperty && (declaration.type?.getText().startsWith("Event<") ?? false);
  }

  function answerOf(type: typescript.Type) {
    const properties = type.getProperties();
    if (properties.some(property => property.name === "dispose")) {
      return ANSWER.disposable;
    }

    return properties.some(isEvent) ? ANSWER.eventSource : ANSWER.other;
  }

  function collect({ namespace, statement }: { namespace: string; statement: typescript.Statement }) {
    if (typescript.isFunctionDeclaration(statement) && statement.name && statement.type) {
      functions.push({
        namespace,
        name: statement.name.text,
        answer: answerOf(checker.getTypeFromTypeNode(statement.type))
      });
      return;
    }

    if (!typescript.isVariableStatement(statement)) {
      return;
    }

    for (const declaration of statement.declarationList.declarations) {
      if (declaration.type?.getText().startsWith("Event<")) {
        events.push({
          namespace,
          name: declaration.name.getText(),
          answer: ANSWER.disposable
        });
      }
    }
  }

  function visit(node: typescript.Node) {
    const isNamespace = typescript.isModuleDeclaration(node) && typescript.isIdentifier(node.name);
    if (isNamespace && node.body && typescript.isModuleBlock(node.body)) {
      for (const statement of node.body.statements) {
        collect({
          namespace: node.name.text,
          statement
        });
      }
      return;
    }

    typescript.forEachChild(node, visit);
  }

  const source = program.getSourceFile(TYPINGS);
  assert.ok(source, `${TYPINGS} is not readable`);
  visit(source);
  return {
    functions,
    events
  };
}

test("every namespace function is forwarded, and what it hands out ends with the generation", () => {
  const { functions, events } = declaredMembers();
  // Overloads repeat a name; any overload answering something to track makes the name one to track
  const members = new Map<string, Member>();
  for (const member of [...functions, ...events]) {
    const key = `${member.namespace}.${member.name}`;
    const isMoreTelling = !members.has(key) || member.answer !== ANSWER.other;
    if (isMoreTelling) {
      members.set(key, member);
    }
  }
  assert.ok(functions.length > 100 && events.length > 30, "the typings were not read");

  const called = new Set<string>();
  const live = new Set<string>();
  /** A disposable that is listed in `live` until disposed. */
  function disposable(name: string) {
    live.add(name);
    return { dispose: () => live.delete(name) };
  }
  const answers: Record<Answer, (key: string) => unknown> = {
    disposable,
    eventSource: key => ({ onDidHappen: () => disposable(key) }),
    other: () => undefined
  };
  const namespaces: Record<string, Record<string, unknown>> = {};
  for (const [key, { namespace, name, answer }] of members) {
    const real = (namespaces[namespace] ??= {});
    real[name] = function (this: unknown) {
      assert.equal(this, real, `${key} ran on another object`);
      called.add(key);
      return answers[answer](key);
    };
  }
  const fake = createFakeVscode();
  const { api, disposeGeneration, dispose } = createLiveApi({
    vscode: {
      ...fake.module,
      ...namespaces
    },
    swapMessage: "liveSwap"
  });
  const wrapped = new Map(Object.entries(api));
  /** Kept across generations: the extension gets a binding, or the same object, rather than one that ends with it. */
  const kept = new Set([
    "languages.createDiagnosticCollection",
    "languages.createLanguageStatusItem",
    "comments.createCommentController",
    "notebooks.createNotebookController",
    "scm.createSourceControl",
    "tests.createTestController",
    "window.createTreeView",
    "window.createWebviewPanel",
    "window.registerTreeDataProvider",
    "window.setStatusBarMessage",
    "window.createInputBox",
    "window.createQuickPick",
    "window.createStatusBarItem",
    "window.createTextEditorDecorationType",
    "window.createOutputChannel",
    "window.createTerminal",
    "window.registerCustomEditorProvider",
    "window.registerWebviewViewProvider"
  ]);

  for (const [key, { namespace, name, answer }] of members) {
    const forwarded: unknown = wrapped.get(namespace);
    assert.ok(isRecord(forwarded), `${namespace} is not forwarded`);
    const member = forwarded[name];
    assert.ok(typeof member === "function", `${key} is not forwarded`);
    const result = member("sample.type", {});
    assert.ok(called.has(key) || namespaces[namespace]?.[name] === undefined, `${key} was not called`);

    if (answer === ANSWER.eventSource) {
      assert.ok(isSource(result), `${key} answered no event source`);
      result.onDidHappen();
      assert.ok(live.has(key), `${key} answered no event source`);
    } else if (answer === ANSWER.disposable && !kept.has(key)) {
      assert.ok(live.has(key), `${key} answered no disposable`);
    }
  }
  assert.equal(called.size, members.size, "a function was not forwarded to VS Code's own");

  assert.deepEqual(disposeGeneration(), []);
  assert.deepEqual(
    [...live].filter(key => !kept.has(key)),
    []
  );
  assert.deepEqual(dispose(), []);
  // Terminals, open boxes and timed messages stay: they are the user's to close
  assert.deepEqual(
    [...live],
    ["window.createQuickPick", "window.createInputBox", "window.setStatusBarMessage", "window.createTerminal"]
  );
});
