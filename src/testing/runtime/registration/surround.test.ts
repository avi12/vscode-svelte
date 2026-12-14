import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";

import {
  defineSurround,
  type SurroundComponent,
  type SurroundRegistration
} from "#entrypoint/registrations/surround.ts";
import type * as registrations from "#runtime/entrypoints/registrations.ts";

const load = createRequire(import.meta.url);
const { register }: typeof registrations = load("#runtime/entrypoints/registrations.ts");

class Pos {
  line: number;
  character: number;
  constructor({ line, character }: { line: number; character: number }) {
    this.line = line;
    this.character = character;
  }

  with(...[line, character]: [number, number]) {
    return new Pos({
      line,
      character
    });
  }
}

class Selection {
  start: Pos;
  end: Pos;
  isEmpty: boolean;
  isSingleLine: boolean;
  constructor({ start, end }: { start: Pos; end: Pos }) {
    this.start = start;
    this.end = end;
    this.isEmpty = start.line === end.line && start.character === end.character;
    this.isSingleLine = start.line === end.line;
  }

  with(...[start, end]: [Pos, Pos]) {
    return new Selection({
      start,
      end
    });
  }
}

function pos(place: { line: number; character: number }) {
  return new Pos(place);
}

class Kind {
  value: string;
  constructor(value: string) {
    this.value = value;
  }

  append(part: string) {
    return new Kind(`${this.value}.${part}`);
  }

  contains(other: Kind) {
    return other.value.startsWith(this.value);
  }
}

/** A document of `text`, as far as the provider reads it. */
function documentOf(text: string) {
  const lines = text.split("\n");
  const document = {
    uri: "file:///a.svelte",
    eol: 1,
    lineAt: (line: number) => ({
      text: lines[line] ?? "",
      range: {
        end: pos({
          line,
          character: (lines[line] ?? "").length
        })
      }
    }),
    positionAt: (offset: number) =>
      pos({
        line: 0,
        character: offset
      }),
    getText(range?: { start: Pos; end: Pos }) {
      if (!range) {
        return text;
      }

      const { start, end } = range;
      return lines
        .slice(start.line, end.line + 1)
        .map((each, index, all) =>
          each.slice(index === 0 ? start.character : 0, index === all.length - 1 ? end.character : undefined)
        )
        .join("\n");
    }
  };
  return document;
}

/** A `vscode` that keeps the provider registered and the text each edit would put in. */
function fakeVscode() {
  const providers: {
    provideCodeActions(...args: unknown[]): Promise<
      {
        title: string;
        kind: string;
        edit: { replaced: string[] };
      }[]
    >;
  }[] = [];
  const replacements: string[] = [];
  const inserts: string[] = [];
  const vscode = Object.assign(JSON.parse("{}"), {
    CodeActionKind: {
      RefactorRewrite: new Kind("refactor.rewrite")
    },
    CodeAction: class {
      title: string;
      kind: unknown;
      edit: unknown;
      constructor(title: string, kind: unknown) {
        this.title = title;
        this.kind = kind;
      }
    },
    WorkspaceEdit: class {
      replace(...[, , replacement]: [unknown, unknown, string]) {
        replacements.push(replacement);
      }

      insert(...[, position, inserted]: [unknown, Pos, string]) {
        inserts.push(`${position.character}:${inserted}`);
      }
    },
    languages: {
      registerCodeActionsProvider(selector: unknown, provider: (typeof providers)[number]) {
        assert.deepEqual(selector, [{ language: "svelte" }]);
        providers.push(provider);
        return { dispose() {} };
      }
    }
  });
  return {
    vscode,
    providers,
    replacements,
    inserts
  };
}

/** Runs the provider on `text` with `from`..`to` selected; answers each action's title and replaced text. */
async function actionsFor({
  text,
  from,
  to,
  components,
  only,
  insertImport
}: {
  text: string;
  from: Pos;
  to: Pos;
  components: readonly SurroundComponent[];
  only?: string;
  insertImport?: SurroundRegistration["insertImport"];
}) {
  const document = documentOf(text);
  const { vscode, providers, replacements, inserts } = fakeVscode();
  register({
    vscode,
    definition: defineSurround({
      components: () => components,
      ...(insertImport ? { insertImport } : {})
    }),
    context: JSON.parse("{}")
  });
  const [provider] = providers;
  const actions =
    (await provider?.provideCodeActions(
      document,
      new Selection({
        start: from,
        end: to
      }),
      {
        only: only ? new Kind(only) : undefined
      }
    )) ?? [];
  return actions.map((action, index) => ({
    title: action.title,
    replacement: replacements[index],
    ...(inserts.length > 0 ? { inserts: [...inserts] } : {})
  }));
}

describe("surround", () => {
  it("wraps a single-line selection inline, with attributes and a label", async () => {
    const actions = await actionsFor({
      text: "  <p>hi</p>",
      from: pos({
        line: 0,
        character: 5
      }),
      to: pos({
        line: 0,
        character: 7
      }),
      components: [
        "Card",
        {
          name: "Stack",
          attributes: 'gap="2"',
          label: "Stack it"
        }
      ]
    });
    assert.deepEqual(actions, [
      {
        title: "Surround with Card",
        replacement: "<Card>hi</Card>"
      },
      {
        title: "Stack it",
        replacement: '<Stack gap="2">hi</Stack>'
      }
    ]);
  });

  it("puts the tags of a multi-line selection on their own lines at its indent", async () => {
    const actions = await actionsFor({
      text: "  <div>\n    <p>a</p>\n\n    <p>b</p>\n  </div>",
      from: pos({
        line: 0,
        character: 0
      }),
      to: pos({
        line: 4,
        character: 8
      }),
      components: ["Card"]
    });
    assert.equal(actions[0]?.replacement, "<Card>\n    <div>\n      <p>a</p>\n\n      <p>b</p>\n    </div>\n  </Card>");
  });

  it("offers nothing for an empty selection or another kind", async () => {
    assert.deepEqual(
      await actionsFor({
        text: "ab",
        from: pos({
          line: 0,
          character: 1
        }),
        to: pos({
          line: 0,
          character: 1
        }),
        components: ["Card"]
      }),
      []
    );
    assert.deepEqual(
      await actionsFor({
        text: "ab",
        from: pos({
          line: 0,
          character: 0
        }),
        to: pos({
          line: 0,
          character: 2
        }),
        components: ["Card"],
        only: "quickfix"
      }),
      []
    );
  });

  it("adds the import of a component that names its module", async () => {
    const actions = await actionsFor({
      text: "<p>hi</p>",
      from: pos({
        line: 0,
        character: 3
      }),
      to: pos({
        line: 0,
        character: 5
      }),
      components: [
        {
          name: "Card",
          importFrom: "lib/components"
        }
      ]
    });
    assert.deepEqual(actions, [
      {
        title: "Surround with Card",
        replacement: "<Card>hi</Card>",
        inserts: [
          `0:<script>
  import { Card } from "lib/components";
</script>

`
        ]
      }
    ]);
  });

  it("lets the extension insert the import instead, and adds none when it answers undefined", async () => {
    const base = {
      text: "<p>hi</p>",
      from: pos({
        line: 0,
        character: 3
      }),
      to: pos({
        line: 0,
        character: 5
      }),
      components: [
        {
          name: "Card",
          importFrom: "lib"
        }
      ]
    };
    const own = await actionsFor({
      ...base,
      insertImport: (_document, spec) => ({
        offset: 1,
        text: `// ${spec.name} `
      })
    });
    assert.deepEqual(own[0]?.inserts, ["1:// Card "]);
    const none = await actionsFor({
      ...base,
      insertImport: () => undefined
    });
    assert.equal(none[0]?.inserts, undefined);
  });
});
