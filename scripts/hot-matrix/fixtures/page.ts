// The fixture's webview page, and the view that shows it
import { FIXTURE } from "./ids.ts";

/** A 1x1 image whose fill the asset cases change. */
export function svg(fill: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="${fill}"/></svg>\n`;
}

export const pageFiles: Record<string, string> = {
  // The page writes there as in a workspace. Shipped with the extension, a write would swap the host module that names
  // the folder, which rejects the calls the next cases have in flight
  ".vscodeignore": "bridge/**\n",
  "entrypoints/page/index.ts": `import { defineWebviewViewProvider } from "vscode-svelte/entrypoints";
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
        const allow = {
          methods: [
            "env.uiKind" as const,
            "env.language" as const,
            "env.appName" as const,
            "window.activeColorTheme" as const,
            "window.showWorkspaceFolderPick" as const
          ],
          configuration: ["hot.greeting"],
          writableConfiguration: ["hot.probe"],
          files: ["bridge"],
          writableFiles: ["bridge"]
        };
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
  import { ConfigurationTarget, env, window, workspace } from "vscode-svelte/window";

  import icon from "@/assets/page.svg";

  import Badge from "./Badge.svelte";
  import { LOGIC } from "./logic.ts";
  import Scene from "./Scene.svelte";

  let count = $state(0);
  let setting = $state("");
  let stored = $state("");
  let uiKind = $state("");
  let uiKindCalls = 0;
  async function askUiKind() {
    uiKindCalls += 1;
    uiKind = "asking";
    uiKind = \`\${await env.uiKind().catch(String)}#\${uiKindCalls}\`;
  }
  let probe = $state("");
  let picked = $state("");
  async function runProbe() {
    probe = "asking";
    probe = await probed().catch(error => \`failed: \${error}\`);
  }
  async function probed() {
    const heard: string[] = [];
    const watching = workspace.createFileSystemWatcher("bridge", change => heard.push(\`\${change.type}:\${change.path}\`));
    await watching.ready;
    await workspace.fs.writeFile("bridge/probe.txt", "probe-written");
    const stat = await workspace.fs.stat("bridge/probe.txt");
    await workspace.getConfiguration("hot").update("probe", "probe-set", ConfigurationTarget.Global);
    const deadline = Date.now() + 5000;
    while (heard.length === 0 && Date.now() < deadline) await new Promise(done => setTimeout(done, 100));
    watching.dispose();
    const theme = await window.activeColorTheme();
    const refused = await workspace.fs.writeFile("elsewhere.txt", "x").then(() => "written", () => "refused");
    return [await env.language(), await env.appName(), typeof theme.kind, stat.size, heard.length > 0, refused].join("|");
  }
  async function pickFolder() {
    picked = "asking";
    picked = (await window.showWorkspaceFolderPick())?.name ?? "none";
  }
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
<button id="ui-kind" onclick={askUiKind}>{uiKind}</button>
<button id="probe" onclick={runProbe}>{probe}</button>
<button id="pick" onclick={pickFolder}>{picked}</button>
<img id="asset" src={icon} alt="" />
<img id="public" src={publicUrl("public.svg")} alt="" />
<button id="count" onclick={() => (count += 1)}>{count}</button>
<p id="importer">importer-v1</p>
<Badge />
<Scene />

<style>
  #component {
    color: rgb(255 0 0);
  }
</style>
`,
  "entrypoints/page/Badge.svelte": `<script lang="ts">
  import { BADGE } from "./badge.ts";
</script>

<p id="badge">badge-v1 {BADGE}</p>

<style>
  #badge {
    color: rgb(255 0 0);
  }
</style>
`,
  "entrypoints/page/badge.ts": `export const BADGE = "export-v1";
`,
  "entrypoints/page/Scene.svelte": `<script lang="ts">
  import { keep, keepCanvas, placeCanvas, renderLoop, startWorker } from "vscode-svelte/page";

  import { COLOR, WORKER_COLOR } from "./draw.ts";
  import shader from "./shade.frag?raw";

  /** A module of one function, \`answer\`, that returns 42: compiling it needs the policy's 'wasm-unsafe-eval'. */
  const WASM = [0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 127, 3, 2, 1, 0, 7, 10, 1, 6, 97, 110, 115, 119, 101, 114, 0, 0, 10, 6, 1, 4, 0, 65, 42, 11];

  const canvas = keepCanvas("scene");
  canvas.id = "scene";
  canvas.width = 8;
  canvas.height = 8;
  const context = keep({ key: "scene-2d", create: () => canvas.getContext("2d") });
  const state = keep({ key: "scene-state", create: () => ({ frames: 0, last: -1, doubled: false, programs: 0 }) });

  const offscreen = keepCanvas("offscreen");
  offscreen.id = "offscreen";
  const worker = keep({
    key: "scene-worker",
    create: () => {
      const started = startWorker(new URL("./spin.worker.js", import.meta.url));
      const control = offscreen.transferControlToOffscreen();
      started.postMessage({ canvas: control }, [control]);
      return started;
    },
    dispose: running => running.terminate()
  });
  worker.postMessage({ color: WORKER_COLOR });
  const program = keep({
    key: "scene-program",
    deps: [shader],
    create: () => ({ source: shader.trim(), made: (state.programs += 1) })
  });
  const wasm = WebAssembly.instantiate(new Uint8Array(WASM)).then(
    ({ instance }) => String(instance.exports["answer"] instanceof Function ? instance.exports["answer"]() : "none"),
    String
  );
  Object.assign(window, { sceneWorker: worker, sceneState: state, sceneProgram: program, sceneWasm: wasm });

  $effect(() =>
    renderLoop({
      key: "scene",
      frame: time => {
        state.doubled ||= time === state.last;
        state.last = time;
        state.frames += 1;
        if (context) {
          context.fillStyle = COLOR;
          context.fillRect(0, 0, 8, 8);
        }
      }
    })
  );
</script>

<div {@attach placeCanvas(canvas)}></div>
<div {@attach placeCanvas(offscreen)}></div>
`,
  "entrypoints/page/draw.ts": `export const COLOR = "rgb(255 0 0)";
export const WORKER_COLOR = "rgb(255 0 0)";
`,
  "entrypoints/page/shade.frag": "shader-v1\n",
  "entrypoints/page/spin.worker.js": `let context;
let color = "";
let frames = 0;
function loop() {
  frames += 1;
  context.fillStyle = color;
  context.fillRect(0, 0, 8, 8);
  requestAnimationFrame(loop);
}
self.addEventListener("message", ({ data }) => {
  if (data.canvas) {
    context = data.canvas.getContext("2d");
    requestAnimationFrame(loop);
  }
  if (data.color) {
    color = data.color;
  }
  if (data.ask && context) {
    const [red, green] = context.getImageData(0, 0, 1, 1).data;
    self.postMessage({ frames, color: \`\${red}-\${green}\` });
  }
});
`,
  "entrypoints/page/logic.ts": `export const LOGIC = "logic-v1";\n`,
  "assets/page.svg": svg("red"),
  "public/public.svg": svg("red")
};
