// Changes of a webview's page and of what it and the host read as settings
import { FIXTURE } from "#matrix/fixtures/ids.ts";
import { svg } from "#matrix/fixtures/page.ts";
import { tsconfigOf } from "#matrix/fixtures/write.ts";

import type { Case, Context } from "./context.ts";
import { changedFrom, element, HELLO, SIDEBAR } from "./reads.ts";

/** The page's count button, whose state tells that the page was never loaded again. */
const COUNT = element("count");
const CLICKS = "3";

/** Shows the page and gives it state to keep. */
export async function openPage(context: Context) {
  await context.ask(`await vscode.commands.executeCommand("${FIXTURE.PAGE_VIEW}.focus")`);
  await context.webview({
    code: element("component"),
    expected: "component"
  });
  await context.tools.webviews(
    `(() => {
    const button = page.getElementById("count");
    if (button && button.textContent !== "3") { for (let left = 3 - Number(button.textContent); left > 0; left--) button.click(); }
    return button ? true : undefined;
  })()`
  );
  await context.webview({
    code: COUNT,
    expected: CLICKS
  });
  await context.tools.webviews(`page.getElementById("count") ? (page.defaultView.matrixMark = "kept") : undefined`);
}

/** What a page reload would clear; the edited component's own state is Svelte's to keep or not. */
const MARK = `page.getElementById("count") ? page.defaultView.matrixMark : undefined`;

/** The edit took, and the page was not loaded again. */
export async function inPage({ context, code, expected }: { context: Context; code: string; expected: string }) {
  await context.webview({
    code,
    expected
  });
  await context.webview({
    code: MARK,
    expected: "kept"
  });
}

/** Writes the page's module whole, so the case holds whichever cases ran before it. */
function writeLogic({ context, version }: { context: Context; version: string }) {
  return context.fixture.write({
    name: "entrypoints/page/logic.ts",
    text: `export const LOGIC = "${version}";
`
  });
}

/** An edit the open page takes while it keeps its state. */
function pageEdit({
  change,
  file,
  from,
  to,
  id
}: {
  change: string;
  file: string;
  from: string;
  to: string;
  id: string;
}) {
  return {
    change,
    async run(context) {
      await openPage(context);
      await context.fixture.edit({
        name: file,
        from,
        to
      });
      await inPage({
        context,
        code: element(id),
        expected: to
      });
    }
  } satisfies Case;
}

const pages: Case[] = [
  {
    change: "webview view provider",
    async run(context) {
      await openPage(context);
      await context.fixture.edit({
        name: "entrypoints/page/index.ts",
        from: "provider-v1",
        to: "provider-v2"
      });
      await context.workbench({
        code: SIDEBAR,
        expected: "provider-v2"
      });
      await context.webview({
        code: COUNT,
        expected: CLICKS
      });
    }
  },
  pageEdit({
    change: "page component",
    file: "entrypoints/page/App.svelte",
    from: "component-v1",
    to: "component-v2",
    id: "component"
  }),
  {
    change: "page style",
    async run(context) {
      await openPage(context);
      await context.fixture.edit({
        name: "entrypoints/page/App.svelte",
        from: "rgb(255 0 0)",
        to: "rgb(0 128 0)"
      });
      const color = `page.defaultView.getComputedStyle(page.getElementById("component")).color`;
      await inPage({
        context,
        code: color,
        expected: "rgb(0, 128, 0)"
      });
    }
  },
  pageEdit({
    change: "page TypeScript module",
    file: "entrypoints/page/logic.ts",
    from: "logic-v1",
    to: "logic-v2",
    id: "logic"
  }),
  {
    change: "page imported asset",
    async run(context) {
      await openPage(context);
      await context.fixture.write({
        name: "assets/page.svg",
        text: svg("green")
      });
      const shown = `(() => {
        const source = page.getElementById("asset")?.src ?? "";
        const key = "matrixAsset";
        page.defaultView.fetch(source, { cache: "reload" }).then(response => response.text()).then(text => { page[key] = text; }, () => {});
        return decodeURIComponent(source) + " " + (page[key] ?? "");
      })()`;
      await context.webview({
        code: shown,
        expected: "green"
      });
    }
  },
  {
    change: "public file",
    async run(context) {
      await openPage(context);
      const source = `page.getElementById("public")?.src`;
      const [before] = await context.tools.webviews(source);
      await context.fixture.write({
        name: "public/public.svg",
        text: svg("green")
      });
      await context.webview({
        code: changedFrom({
          code: source,
          before
        }),
        expected: "changed"
      });
    }
  },
  {
    change: "page mounting module",
    async run(context) {
      await openPage(context);
      await context.fixture.edit({
        name: "entrypoints/page/main.ts",
        from: "entry-v1",
        to: "entry-v2"
      });
      await context.webview({
        code: `page.getElementById("app")?.dataset.entry`,
        expected: "entry-v2"
      });
    }
  }
];

const settings: Case[] = [
  {
    change: "message catalog",
    async run(context) {
      await context.fixture.edit({
        name: "_locales/en/messages.json",
        from: "message-v1",
        to: "message-v2"
      });
      await context.host({
        code: HELLO,
        expected: "message-v2"
      });
    }
  },
  {
    change: "tsconfig paths",
    isRestartingAll: true,
    async run(context) {
      await context.fixture.write({
        name: "tsconfig.json",
        text: tsconfigOf("b")
      });
      await context.host({
        code: HELLO,
        expected: "alias-b"
      });
    }
  },
  {
    change: ".env file",
    isRestartingAll: true,
    async run(context) {
      const read = "return globalThis.hotFixture.runs.hello";
      const before = Number(await context.ask(read));
      await context.fixture.write({
        name: ".env",
        text: "HOT_VALUE=env-v2\n"
      });
      await context.host({
        code: `return (${before} < globalThis.hotFixture.runs.hello) ? "restarted" : "not yet"`,
        expected: "restarted"
      });
    }
  },
  {
    change: "vscode-svelte.config.ts",
    isRestartingAll: true,
    async run(context) {
      await context.fixture.edit({
        name: "vscode-svelte.config.ts",
        from: "defineConfig({",
        to: "defineConfig({ rootAlias: true,"
      });
      await context.fixture.edit({
        name: "utils/shared.ts",
        from: "shared-v6",
        to: "shared-v7"
      });
      await context.host({
        code: HELLO,
        expected: "shared-v7"
      });
    }
  },
  {
    change: "pages Vite config",
    async run(context) {
      await openPage(context);
      await context.fixture.edit({
        name: "vite.config.ts",
        from: "plugins: [svelte()]",
        to: "plugins: [svelte()], build: {}"
      });
      await writeLogic({
        context,
        version: "logic-v3"
      });
      await context.webview({
        code: element("logic"),
        expected: "logic-v3"
      });
    }
  },
  {
    change: "Svelte config",
    async run(context) {
      await context.fixture.write({
        name: "svelte.config.js",
        text: "export default {};\n"
      });
      await writeLogic({
        context,
        version: "logic-v4"
      });
      await context.webview({
        code: element("logic"),
        expected: "logic-v4"
      });
    }
  },
  {
    change: "added dependency",
    isRestartingAll: true,
    async run(context) {
      const { fixture } = context;
      const manifest = JSON.stringify({
        name: "added-dep",
        type: "module",
        exports: "./index.js"
      });
      await fixture.write({
        name: "node_modules/added-dep/package.json",
        text: manifest
      });
      await fixture.write({
        name: "node_modules/added-dep/index.js",
        text: `export const DEPENDED = "dependency-v1";\n`
      });
      await fixture.set({
        path: ["dependencies"],
        value: {
          "added-dep": "1.0.0"
        }
      });
      await fixture.write({
        name: "bun.lock",
        text: `{ "added": "added-dep" }\n`
      });
      await fixture.edit({
        name: "entrypoints/hello.ts",
        from: `import { SHARED }`,
        to: `import { DEPENDED } from "added-dep";\nimport { SHARED }`
      });
      await fixture.edit({
        name: "entrypoints/hello.ts",
        from: `"hello-v2",`,
        to: `"hello-v2", DEPENDED,`
      });
      await context.host({
        code: HELLO,
        expected: "dependency-v1"
      });
    }
  }
];

export const webviewCases = [...pages, ...settings];
