// The aliases and `define` of the Vite configs, which dev hands its servers as plain data, and the plugins of the host
// modules' config, which run over them: an edit of either config, or of a plugin's input, reaches the host modules and the open page with no window or page reload
import { COMMAND } from "#matrix/fixtures/ids.ts";

import type { Case, Context } from "./context.ts";
import { run } from "./host/shared.ts";
import { element } from "./reads.ts";
import { inPage, openPage } from "./webview.ts";

const HOST_CONFIG = "vite.host.ts";
const OUTSIDE_INPUT = "../matrix-outside-input.txt";
const HOT_MODULE = "utils/hot-value.ts";
const CONFIG_FILE = "vscode-svelte.config.ts";
const PLUGIN_ENTRY = "entrypoints/vite-plugged.ts";
const PLUGIN_INPUT = "utils/plugin-input.txt";
const HOST_ENTRY = "entrypoints/vite-defined.ts";
const PAGE_MODULE = "entrypoints/page/vite-defined.ts";

/** A Vite config of a define and an alias to one of the two `utils` folders, and the plugins of the pages'. */
function viteConfig({
  flag,
  version,
  folder,
  isPages
}: {
  flag: string;
  version: string;
  folder: string;
  isPages: boolean;
}) {
  const plugins = isPages ? `import { svelte } from "@sveltejs/vite-plugin-svelte";\n` : "";
  return `${plugins}import { fileURLToPath } from "node:url";

export default {
  ${isPages ? "plugins: [svelte()]," : ""}
  define: { ${flag}: JSON.stringify("${version}"), "import.meta.env.VITE_MATRIX": JSON.stringify("env-${version}") },
  resolve: { alias: [{ find: "~shared", replacement: fileURLToPath(new URL("./utils/${folder}", import.meta.url)) }] }
};
`;
}

/** Names the host modules' Vite config, once. */
async function nameHostConfig({ fixture }: Context) {
  const configuration = await fixture.read(CONFIG_FILE);
  if (configuration.includes("hostConfigFile")) {
    return;
  }

  await fixture.edit({
    name: CONFIG_FILE,
    from: "defineConfig({",
    to: `defineConfig({ hostConfigFile: "${HOST_CONFIG}",`
  });
}

/** A config whose plugin answers a virtual module made from the input file, and puts `mark` and it into modules. */
function pluginConfig(mark: string) {
  return `import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const input = fileURLToPath(new URL("./${PLUGIN_INPUT}", import.meta.url));
const read = () => JSON.stringify(readFileSync(input, "utf8").trim());

const outside = fileURLToPath(new URL("./${OUTSIDE_INPUT}", import.meta.url));

export default {
  plugins: [{
    name: "matrix-plugin",
    config: () => ({ define: { __FROM_PLUGIN__: JSON.stringify("plugin-define") } }),
    resolveId: (id: string) => (id === "virtual:matrix-word" ? "\\0virtual:matrix-word" : undefined),
    load(id: string) {
      if (id !== "\\0virtual:matrix-word") return;
      this.addWatchFile(input);
      return "export default " + read();
    },
    transform(code: string) {
      if (!code.includes("__MARK__")) return;
      this.addWatchFile(input);
      this.addWatchFile(outside);
      code = code.replaceAll("__OUTSIDE__", JSON.stringify(readFileSync(outside, "utf8").trim()));
      return code.replaceAll("__MARK__", JSON.stringify("${mark}")).replaceAll("__INPUT__", read());
    }
  }]
};
`;
}

async function plugins(context: Context) {
  await context.fixture.write({
    name: PLUGIN_INPUT,
    text: "input-v1\n"
  });
  await context.fixture.write({
    name: OUTSIDE_INPUT,
    text: "outside-v1\n"
  });
  await context.fixture.write({
    name: HOST_CONFIG,
    text: pluginConfig("mark-v1")
  });
  await nameHostConfig(context);
  await context.fixture.write({
    name: PLUGIN_ENTRY,
    text: `import { defineCommand } from "vscode-svelte/entrypoints";

import word from "virtual:matrix-word";

export default defineCommand({ command: "${COMMAND.ADDED}", callback: () => \`\${word}+\${__MARK__}+\${__INPUT__}\` });
`
  });
  await context.host({
    code: run(COMMAND.ADDED),
    expected: "input-v1+mark-v1+input-v1"
  });
  await context.fixture.write({
    name: PLUGIN_INPUT,
    text: "input-v2\n"
  });
  await context.host({
    code: run(COMMAND.ADDED),
    expected: "input-v2+mark-v1+input-v2"
  });
  await context.fixture.write({
    name: HOST_CONFIG,
    text: pluginConfig("mark-v2")
  });
  await context.host({
    code: run(COMMAND.ADDED),
    expected: "input-v2+mark-v2+input-v2"
  });
  await context.fixture.edit({
    name: PLUGIN_ENTRY,
    from: "${word}+",
    to: "edited+${word}+"
  });
  await context.host({
    code: run(COMMAND.ADDED),
    expected: "edited+input-v2+mark-v2+input-v2"
  });
  await context.fixture.edit({
    name: PLUGIN_ENTRY,
    from: "edited+",
    to: "${__FROM_PLUGIN__}+${__OUTSIDE__}+"
  });
  await context.host({
    code: run(COMMAND.ADDED),
    expected: "plugin-define+outside-v1+input-v2+mark-v2+input-v2"
  });
  await context.fixture.write({
    name: OUTSIDE_INPUT,
    text: "outside-v2\n"
  });
  await context.host({
    code: run(COMMAND.ADDED),
    expected: "plugin-define+outside-v2+input-v2+mark-v2+input-v2"
  });
  await context.fixture.remove(OUTSIDE_INPUT);
  await context.fixture.remove(PLUGIN_ENTRY);
}

/** A module that accepts its own updates takes an edit with no entrypoint starting anew. */
async function hotAccept(context: Context) {
  await context.fixture.write({
    name: HOT_MODULE,
    text: `export const HOT_VALUE = "hot-v1";

Reflect.set(globalThis, "matrixHotValue", HOT_VALUE);
import.meta.hot?.accept();
`
  });
  await context.fixture.write({
    name: HOST_ENTRY,
    text: `import { defineCommand } from "vscode-svelte/entrypoints";

import "../utils/hot-value.ts";

export default defineCommand({ command: "${COMMAND.ADDED}", callback: () => String(Reflect.get(globalThis, "matrixHotValue")) });
`
  });
  await context.host({
    code: run(COMMAND.ADDED),
    expected: "hot-v1"
  });
  await context.fixture.edit({
    name: HOT_MODULE,
    from: "hot-v1",
    to: "hot-v2"
  });
  await context.host({
    code: run(COMMAND.ADDED),
    expected: "hot-v2"
  });
  await context.fixture.remove(HOST_ENTRY);
}

async function hostSide(context: Context) {
  await context.fixture.write({
    name: HOST_CONFIG,
    text: viteConfig({
      flag: "__HOST_FLAG__",
      version: "host-define-v1",
      folder: "a",
      isPages: false
    })
  });
  await nameHostConfig(context);
  await context.fixture.write({
    name: HOST_ENTRY,
    text: `import { defineCommand } from "vscode-svelte/entrypoints";

import { ALIASED } from "~shared/name.ts";

export default defineCommand({ command: "${COMMAND.ADDED}", callback: () => \`\${__HOST_FLAG__}+\${ALIASED}\` });
`
  });
  await context.host({
    code: run(COMMAND.ADDED),
    expected: "host-define-v1+alias-a"
  });
  await context.fixture.write({
    name: HOST_CONFIG,
    text: viteConfig({
      flag: "__HOST_FLAG__",
      version: "host-define-v2",
      folder: "b",
      isPages: false
    })
  });
  await context.host({
    code: run(COMMAND.ADDED),
    expected: "host-define-v2+alias-b"
  });
  await context.fixture.remove(HOST_ENTRY);
}

async function pageSide(context: Context) {
  await openPage(context);
  await context.fixture.write({
    name: "vite.config.ts",
    text: viteConfig({
      flag: "__PAGE_FLAG__",
      version: "page-define-v1",
      folder: "a",
      isPages: true
    })
  });
  // A dependency is pre-bundled, and takes the defines as Vite's optimizer gives them
  await context.fixture.write({
    name: "node_modules/matrix-defined/package.json",
    text: `{ "name": "matrix-defined", "type": "module", "main": "index.js" }\n`
  });
  await context.fixture.write({
    name: "node_modules/matrix-defined/index.js",
    text: "export const FROM_DEPENDENCY = __PAGE_FLAG__;\n"
  });
  await context.fixture.write({
    name: PAGE_MODULE,
    text: `import { FROM_DEPENDENCY } from "matrix-defined";

import { ALIASED } from "~shared/name.ts";

export const DEFINED = \`\${__PAGE_FLAG__}+\${ALIASED}+\${import.meta.env.VITE_MATRIX}+dep-\${FROM_DEPENDENCY}\`;
`
  });
  await context.fixture.write({
    name: "entrypoints/page/logic.ts",
    text: `export { DEFINED as LOGIC } from "./vite-defined.ts";\n`
  });
  await inPage({
    context,
    code: element("logic"),
    expected: "page-define-v1+alias-a+env-page-define-v1+dep-page-define-v1"
  });
  await context.fixture.write({
    name: "vite.config.ts",
    text: viteConfig({
      flag: "__PAGE_FLAG__",
      version: "page-define-v2",
      folder: "b",
      isPages: true
    })
  });
  await inPage({
    context,
    code: element("logic"),
    expected: "page-define-v2+alias-b+env-page-define-v2+dep-page-define-v2"
  });
}

export const viteConfigCases: Case[] = [
  {
    change: "Vite define and alias",
    isRestartingAll: true,
    async run(context) {
      await hostSide(context);
      await pageSide(context);
    }
  },
  {
    change: "Vite plugins in host modules",
    isRestartingAll: true,
    run: plugins
  },
  {
    change: "import.meta.hot.accept in a host module",
    run: hotAccept
  }
];
