// The aliases and `define` of the Vite configs, which dev hands its servers as plain data: an edit of either config
// reaches the host modules and the open page with no window or page reload
import { COMMAND } from "#matrix/fixtures/ids.ts";

import type { Case, Context } from "./context.ts";
import { run } from "./host/shared.ts";
import { element } from "./reads.ts";
import { inPage, openPage } from "./webview.ts";

const HOST_CONFIG = "vite.host.ts";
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
  await context.fixture.edit({
    name: "vscode-svelte.config.ts",
    from: "defineConfig({",
    to: `defineConfig({ hostConfigFile: "${HOST_CONFIG}",`
  });
  await context.fixture.write({
    name: HOST_ENTRY,
    text: `import { defineCommand } from "vscode-svelte/entrypoint";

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
  }
];
