// The terminal helpers against the fake VS Code: reuse by name, sending, the web refusal and selection references
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import * as mini from "zod/mini";

import { provideZod } from "#runtime/shared/zod/instance.ts";
import { fakeEditor, useFakeVscode } from "#testing/window/fake-vscode-module.ts";

useFakeVscode();
// The icon guard is the runtime's, which the extension host hands zod
provideZod(mini);
const { createTerminal, findTerminal, selectionReference, selectionText, TerminalPlace, TerminalUnavailableError } =
  await import("./terminal.ts");
const { bracketed, spanOf } = await import("./reference.ts");

const UI_KIND = {
  DESKTOP: 1,
  WEB: 2
} as const;
/** The fake module itself: its namespaces are the objects the code under test reads. */
const fake = await import("vscode");

interface FakeTerminal {
  name: string;
  exitStatus?: { code: number | undefined };
  sent: [string, boolean][];
  sendText(text: string, shouldExecute: boolean): void;
  show(): void;
  dispose(): void;
}

function fakeTerminal(name: string) {
  const sent: [string, boolean][] = [];
  const terminal: FakeTerminal = {
    name,
    sent,
    sendText(text, shouldExecute) {
      sent.push([text, shouldExecute]);
    },
    show: () => undefined,
    dispose: () => undefined
  };
  return terminal;
}

let terminals: FakeTerminal[] = [];
let closeListeners: ((terminal: object) => void)[] = [];

beforeEach(() => {
  terminals = [];
  closeListeners = [];
  fakeEditor.calls.length = 0;
  Object.assign(fake.env, { uiKind: UI_KIND.DESKTOP });
  Object.assign(fake.window, {
    get terminals() {
      return terminals;
    },
    createTerminal(options: { name: string }) {
      fakeEditor.calls.push({
        method: "createTerminal",
        args: [options]
      });
      const terminal = fakeTerminal(options.name);
      terminals.push(terminal);
      return terminal;
    },
    onDidCloseTerminal(listener: (terminal: object) => void) {
      closeListeners.push(listener);
      return { dispose: () => undefined };
    },
    activeTextEditor: undefined
  });
  Object.assign(fake.workspace, { asRelativePath: (uri: { path: string }) => uri.path });
});

describe("createTerminal", () => {
  it("runs the command as the shell, and takes the running one of the same name after", () => {
    const first = createTerminal({
      name: "Agent",
      command: "claude",
      args: ["--resume"],
      place: TerminalPlace.EDITOR
    });
    const second = createTerminal({
      name: "Agent",
      command: "claude"
    });
    assert.equal(first.isReused, false);
    assert.equal(second.isReused, true);
    assert.equal(second.terminal, first.terminal);
    assert.deepEqual(
      fakeEditor.calls.map(call => call.args[0]),
      [
        {
          name: "Agent",
          shellPath: "claude",
          shellArgs: ["--resume"],
          location: 2
        }
      ]
    );
  });

  it("opens a new one once the old one exited", () => {
    const first = createTerminal({ name: "Agent" });
    Object.assign(first.terminal, {
      exitStatus: {
        code: 0
      }
    });
    assert.equal(createTerminal({ name: "Agent" }).isReused, false);
  });

  it("draws a codicon of the shared icon model on the tab", () => {
    createTerminal({
      name: "Agent",
      icon: "$(sparkle)"
    });
    assert.deepEqual(fakeEditor.calls.map(call => call.args[0]).at(0), {
      name: "Agent",
      iconPath: new fake.ThemeIcon("sparkle", undefined)
    });
  });

  it("refuses in a browser with its own error", () => {
    Object.assign(fake.env, { uiKind: UI_KIND.WEB });
    assert.throws(() => createTerminal({ name: "Agent" }), TerminalUnavailableError);
  });

  it("rejects a spec that is not one", () => {
    assert.throws(() => createTerminal({ name: "" }));
  });
});

describe("TerminalHandle", () => {
  it("sends text, bracketed when asked, executing by default", () => {
    const agent = createTerminal({ name: "Agent" });
    agent.sendText("ls");
    agent.sendText("@a.ts#L1", {
      shouldExecute: false,
      isBracketedPaste: true
    });
    assert.deepEqual(terminals[0]?.sent, [
      ["ls", true],
      [bracketed("@a.ts#L1"), false]
    ]);
  });

  it("reports the exit code of its own terminal only", () => {
    const agent = createTerminal({ name: "Agent" });
    const other = createTerminal({ name: "Other" });
    const codes: (number | undefined)[] = [];
    agent.onExit(code => codes.push(code));
    for (const listener of closeListeners) {
      listener(
        Object.assign(other.terminal, {
          exitStatus: {
            code: 1
          }
        })
      );
      listener(
        Object.assign(agent.terminal, {
          exitStatus: {
            code: 0
          }
        })
      );
    }
    assert.deepEqual(codes, [0]);
  });

  it("is found by name by code that did not open it", () => {
    createTerminal({ name: "Agent" });
    assert.equal(findTerminal("Agent")?.isReused, true);
    assert.equal(findTerminal("Missing"), undefined);
  });
});

describe("selection", () => {
  function select({ start, end }: { start: [number, number]; end: [number, number] }) {
    const isEmpty = start[0] === end[0] && start[1] === end[1];
    Object.assign(fake.window, {
      activeTextEditor: {
        selection: {
          start: {
            line: start[0],
            character: start[1]
          },
          end: {
            line: end[0],
            character: end[1]
          },
          isEmpty
        },
        document: {
          uri: {
            path: String.raw`src\app.ts`
          },
          getText: () => "selected"
        }
      }
    });
  }

  it("names the lines, one or a range, with forward slashes", () => {
    select({
      start: [9, 2],
      end: [19, 4]
    });
    assert.equal(selectionReference(), "@src/app.ts#L10-20");
    select({
      start: [4, 0],
      end: [4, 3]
    });
    assert.equal(selectionReference(), "@src/app.ts#L5");
  });

  it("leaves out the line a whole-line selection ends on", () => {
    assert.deepEqual(
      spanOf({
        path: "a",
        start: {
          line: 0,
          character: 0
        },
        end: {
          line: 2,
          character: 0
        }
      }),
      {
        path: "a",
        startLine: 1,
        endLine: 2
      }
    );
  });

  it("takes a format of the plugin's own", () => {
    select({
      start: [0, 0],
      end: [1, 1]
    });
    assert.equal(
      selectionReference({ format: ({ path, startLine, endLine }) => `${path}:${startLine}:${endLine}` }),
      "src/app.ts:1:2"
    );
  });

  it("gives the text, and nothing for an empty selection or no editor", () => {
    select({
      start: [0, 0],
      end: [0, 3]
    });
    assert.equal(selectionText(), "selected");
    select({
      start: [0, 0],
      end: [0, 0]
    });
    assert.equal(selectionText(), undefined);
    Object.assign(fake.window, { activeTextEditor: undefined });
    assert.equal(selectionReference(), undefined);
  });
});
