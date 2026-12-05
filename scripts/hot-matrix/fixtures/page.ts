// The fixture's webview page, and the view that shows it
import { FIXTURE } from "./ids.ts";

/** A 1x1 image whose fill the asset cases change. */
export function svg(fill: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="${fill}"/></svg>\n`;
}

export const pageFiles: Record<string, string> = {
  "entrypoints/page/index.ts": `import { defineWebviewViewProvider } from "vscode-svelte/entrypoint";
import { commands } from "vscode";
import { createWeb } from "vscode-svelte/web";
import { showPage } from "vscode-svelte/webview";

export default defineWebviewViewProvider({
  viewId: "${FIXTURE.PAGE_VIEW}",
  createProvider: context => {
    const web = createWeb({ context });
    const store = (value: string) => web.chrome.storage.local.set({ hotKey: value });
    context.subscriptions.push(commands.registerCommand("hot.web.store", store));
    return {
      resolveWebviewView(view) {
        view.description = "provider-v1 bridge-v1";
        const { extensionUri } = context;
        const allow = { methods: [], configuration: ["hot.greeting"] };
        const shown = showPage({ webview: view.webview, extensionUri, page: "page", allow });
        const bridge = web.serveWebview({ webview: view.webview, allow: { storageKeys: ["hotKey"] } });
        view.onDidDispose(() => {
          shown.dispose();
          bridge.dispose();
        });
      }
    };
  }
});
`,
  "entrypoints/page/main.ts": `import { mount } from "svelte";

import App from "./App.svelte";

const target = document.getElementById("app");
if (target) {
  target.dataset["entry"] = "entry-v1";
  mount(App, { target });
}
`,
  "entrypoints/page/App.svelte": `<script lang="ts">
  import { publicUrl } from "vscode-svelte/page";
  import { connectWeb } from "vscode-svelte/web/page";
  import { workspace } from "vscode-svelte/window";

  import icon from "@/assets/page.svg";

  import { LOGIC } from "./logic.ts";

  let count = $state(0);
  let setting = $state("");
  let stored = $state("");
  void workspace.onDidChangeConfiguration(["hot.greeting"], async () => {
    setting = String(await workspace.getConfiguration("hot").get("greeting"));
  });
  connectWeb().chrome.storage.onChanged.addListener(changes => (stored = String(changes["hotKey"]?.newValue)));
</script>

<p id="component">component-v1</p>
<p id="logic">{LOGIC}</p>
<p id="bridged">bridged-v1</p>
<p id="setting">{setting}</p>
<p id="stored">{stored}</p>
<img id="asset" src={icon} alt="" />
<img id="public" src={publicUrl("public.svg")} alt="" />
<button id="count" onclick={() => (count += 1)}>{count}</button>

<style>
  #component {
    color: rgb(255 0 0);
  }
</style>
`,
  "entrypoints/page/logic.ts": `export const LOGIC = "logic-v1";\n`,
  "assets/page.svg": svg("red"),
  "public/public.svg": svg("red")
};
