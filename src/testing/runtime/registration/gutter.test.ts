import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { setImmediate } from "node:timers/promises";

import { defineColors, defineGutterText, defineMarkers } from "#entrypoint/gutter/index.ts";
import type * as actionsModule from "#runtime/entrypoints/gutter/actions.ts";
import type * as colorsModule from "#runtime/entrypoints/gutter/colors.ts";
import type * as textModule from "#runtime/entrypoints/gutter/gutter-text.ts";
import type * as registrations from "#runtime/entrypoints/registrations.ts";

const load = createRequire(import.meta.url);
const { register }: typeof registrations = load("#runtime/entrypoints/registrations.ts");
const { actionsOf, commandLink, escapeMarkdown, groupBy, lineOfMarker, popupMarkdown }: typeof actionsModule = load(
  "#runtime/entrypoints/gutter/actions.ts"
);
const { formatHex, parseHex }: typeof colorsModule = load("#runtime/entrypoints/gutter/colors.ts");
const { columnWidth }: typeof textModule = load("#runtime/entrypoints/gutter/gutter-text.ts");

describe("gutter actions", () => {
  it("lists the clicks, then the menu entries", async () => {
    const ran: string[] = [];
    const opened: unknown[] = [];
    const actions = actionsOf({
      markers: [
        {
          tooltip: "A",
          onClick: () => ran.push("a"),
          menu: [
            {
              title: "M",
              run: () => ran.push("m")
            }
          ]
        },
        {
          label: "B",
          target: {
            path: "b.ts"
          }
        },
        { tooltip: "informs only" }
      ],
      open: targets => opened.push(targets)
    });
    assert.deepEqual(
      actions.map(({ title }) => title),
      ["A", "B", "M"]
    );
    const click = {
      line: 0,
      document: JSON.parse("{}")
    };
    for (const action of actions) {
      await action.run(click);
    }

    assert.deepEqual(ran, ["a", "m"]);
    assert.deepEqual(opened, [[{ path: "b.ts" }]]);
  });

  it("places a marker by line or offset, and groups in order", () => {
    assert.equal(
      lineOfMarker({
        marker: {
          line: 3,
          offset: 99
        },
        lineAt: () => 9
      }),
      3
    );
    assert.equal(
      lineOfMarker({
        marker: {
          offset: 12
        },
        lineAt: offset => offset / 4
      }),
      3
    );
    const groups = groupBy({
      values: [1, 2, 3, 4],
      keyOf: value => value % 2
    });
    assert.deepEqual(
      [...groups],
      [
        [1, [1, 3]],
        [0, [2, 4]]
      ]
    );
  });

  it("writes the popup with escaped text and command links", () => {
    const link = commandLink({
      command: "c",
      uri: "file:///a",
      line: 1,
      index: 0
    });
    assert.equal(JSON.parse(decodeURIComponent(link.replace("command:c?", ""))).join(), "file:///a,1,0");
    assert.equal(escapeMarkdown("*a*"), "\\*a\\*");
    const markdown = popupMarkdown({
      markers: [
        {
          tooltip: "Tip",
          popup: "**bold**"
        }
      ],
      actions: [{ title: "Run" }],
      linkOf: () => "command:x"
    });
    assert.equal(markdown, "Tip\n\n**bold**\n\n[Run](command:x)");
  });
});

describe("colour squares", () => {
  it("reads and writes hex", () => {
    assert.deepEqual(parseHex("#f00"), {
      red: 1,
      green: 0,
      blue: 0,
      alpha: 1
    });
    assert.equal(parseHex("#ff000080")?.alpha, 128 / 255);
    assert.equal(parseHex("red"), undefined);
    assert.equal(parseHex("#12345"), undefined);
    assert.equal(
      formatHex({
        red: 1,
        green: 0,
        blue: 0,
        alpha: 1
      }),
      "#ff0000"
    );
    assert.equal(
      formatHex({
        red: 0,
        green: 0,
        blue: 1,
        alpha: 0.5
      }),
      "#0000ff80"
    );
  });

  it("registers a colour provider that writes what present answers", async () => {
    let provider:
      | {
          provideColorPresentations(color: unknown, context: unknown): Promise<{ label: string }[]>;
        }
      | undefined;
    const vscode = JSON.parse("{}");
    Object.assign(vscode, {
      ColorPresentation: class {
        label: string;
        constructor(label: string) {
          this.label = label;
        }
      },
      languages: {
        registerColorProvider(_selector: unknown, made: typeof provider) {
          provider = made;
          return { dispose() {} };
        }
      }
    });
    register({
      vscode,
      context: JSON.parse("{}"),
      definition: defineColors({
        run: () => [],
        present: ({ color }) => `color(${color})`
      })
    });
    const document = { offsetAt: () => 0 };
    assert.ok(provider);
    const [made] = await provider.provideColorPresentations(
      {
        red: 0,
        green: 1,
        blue: 0,
        alpha: 1
      },
      {
        document,
        range: {}
      }
    );
    assert.equal(made?.label, "color(#00ff00)");
  });
});

describe("gutter text", () => {
  it("sizes the column by the longest text unless given", () => {
    assert.equal(columnWidth({ lines: [{ text: "ab" }, { text: "abcd" }] }), 4);
    assert.equal(
      columnWidth({
        lines: [{ text: "ab" }],
        width: 9
      }),
      9
    );
  });
});

function fakeVscode() {
  const set: {
    type: number;
    ranges: unknown[];
  }[] = [];
  const disposed: number[] = [];
  const commands: string[] = [];
  let types = 0;
  function range(line: number) {
    return {
      line,
      with: () => ({ line }),
      start: {
        line
      }
    };
  }
  const document = {
    uri: {
      toString: () => "file:///a.ts"
    },
    lineCount: 3,
    positionAt: (offset: number) => ({ line: Math.floor(offset / 10) }),
    lineAt: (line: number) => ({ range: range(line) })
  };
  const changeListeners: ((change: { document: unknown }) => void)[] = [];
  function event() {
    return { dispose() {} };
  }

  function onChange(listener: (change: { document: unknown }) => void) {
    changeListeners.push(listener);
    return { dispose() {} };
  }

  const disposable = { dispose() {} };
  const vscode = JSON.parse("{}");
  Object.assign(vscode, {
    EventEmitter: class {
      event = event;
      fire() {}
      dispose() {}
    },
    ThemeColor: class {},
    Uri: {
      parse: (value: string) => ({ value }),
      joinPath: () => ({}),
      file: () => ({})
    },
    window: {
      createTextEditorDecorationType() {
        types += 1;
        const id = types;
        return {
          id,
          dispose: () => disposed.push(id)
        };
      },
      visibleTextEditors: [
        {
          document,
          setDecorations: (type: { id: number }, ranges: unknown[]) =>
            set.push({
              type: type.id,
              ranges
            })
        }
      ],
      onDidChangeVisibleTextEditors: event
    },
    workspace: {
      onDidChangeTextDocument: onChange,
      textDocuments: [document]
    },
    commands: {
      registerCommand(id: string) {
        commands.push(id);
        return disposable;
      }
    },
    languages: {
      match: () => 1,
      registerHoverProvider: () => disposable,
      registerCodeLensProvider: () => disposable
    }
  });
  return {
    vscode,
    set,
    disposed,
    commands,
    change() {
      for (const listener of changeListeners) {
        listener({ document });
      }
    }
  };
}

describe("gutter markers", () => {
  it("draws one decoration type per icon, registers the line menu, and disposes all on a swap", async () => {
    const { vscode, set, disposed, commands } = fakeVscode();
    const made = register({
      vscode,
      context: JSON.parse('{ "extensionUri": {} }'),
      definition: defineMarkers({
        lineMenuCommand: "lab.gutterMenu",
        hasCodeLens: true,
        run: () => [
          {
            line: 0,
            icon: {
              text: "A"
            }
          },
          {
            offset: 15,
            icon: {
              text: "A"
            }
          },
          {
            line: 2,
            icon: "$(bug)"
          },
          { line: 9 }
        ]
      })
    });
    await setImmediate();
    assert.ok(commands.includes("lab.gutterMenu"));
    const drawn = set.map(({ ranges }) => ranges.length).toSorted();
    assert.deepEqual(drawn, [1, 2]);
    made.dispose();
    assert.equal(disposed.length, 2);
  });

  it("drops an answer that a newer one overtook", async () => {
    const { vscode, set, change } = fakeVscode();
    let calls = 0;
    const gate = Promise.withResolvers<void>();
    register({
      vscode,
      context: JSON.parse("{}"),
      definition: defineGutterText({
        async run() {
          calls += 1;

          if (calls === 1) {
            await gate.promise;
            return [
              {
                line: 0,
                text: "old"
              }
            ];
          }

          return [
            {
              line: 0,
              text: "new"
            }
          ];
        }
      })
    });
    // The document changes while the first answer is pending: the second answer wins
    change();
    await setImmediate();
    gate.resolve();
    await setImmediate();
    assert.equal(set.length, 1);
    assert.match(JSON.stringify(set[0]?.ranges), /new/u);
  });
});
