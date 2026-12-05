// Graphics in a page: which drawing APIs VS Code's webviews offer, and a canvas, its context, its render loop and
// a worker drawing into an OffscreenCanvas, all kept while the drawing code is edited
import type { Case, Context } from "./context.ts";
import { openPage } from "./webview.ts";

/** What each drawing API answers in the page: whether it is there, and what stands behind it. */
const PROBE = `(async () => {
  const view = page.defaultView;
  const canvas = () => page.createElement("canvas");
  const gl = canvas().getContext("webgl");
  const gl2 = canvas().getContext("webgl2");
  const debug = gl?.getExtension("WEBGL_debug_renderer_info");
  const source = "self.onmessage = ({ data }) => self.postMessage(Boolean(data.getContext('2d')))";
  const url = view.URL.createObjectURL(new view.Blob([source], { type: "text/javascript" }));
  const worker = new view.Worker(url);
  const offscreen = canvas().transferControlToOffscreen();
  const answered = new Promise(resolve => (worker.onmessage = ({ data }) => resolve(data)));
  worker.postMessage(offscreen, [offscreen]);
  const inWorker = await Promise.race([answered, new Promise(resolve => setTimeout(resolve, 5000, "no answer"))]);
  worker.terminate();
  const gpu = view.navigator.gpu;
  const adapter = gpu ? await gpu.requestAdapter().catch(error => String(error)) : undefined;
  const device = adapter && typeof adapter === "object" ? await adapter.requestDevice().then(() => true, String) : false;
  return JSON.stringify({
    canvas2d: Boolean(canvas().getContext("2d")),
    offscreenWorker: inWorker,
    webgl: Boolean(gl),
    webgl2: Boolean(gl2),
    renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER),
    gpu: Boolean(gpu),
    adapter: adapter === null ? "null" : typeof adapter === "object" ? adapter.info?.vendor ?? "adapter" : adapter,
    device
  });
})()`;

/** The kept scene, as one line: its canvas's mark, its frames, whether a frame was drawn twice, and its colors. */
const SCENE = `(async () => {
  const view = page.defaultView;
  const canvas = page.getElementById("scene");
  const state = view.sceneState;
  const worker = view.sceneWorker;
  if (!canvas || !state || !worker) return undefined;
  const [red, green] = canvas.getContext("2d").getImageData(0, 0, 1, 1).data;
  const drawn = await new Promise(resolve => {
    worker.addEventListener("message", ({ data }) => resolve(data), { once: true });
    setTimeout(resolve, 3000, { frames: -1, color: "silent" });
    worker.postMessage({ ask: true });
  });
  return JSON.stringify({
    canvas: canvas.matrixMark ?? "new",
    worker: worker.matrixMark ?? "new",
    frames: state.frames,
    workerFrames: drawn.frames,
    doubled: state.doubled,
    color: "c" + red + "-" + green,
    workerColor: "w" + drawn.color
  });
})()`;

/** The kept program: the shader text it was made from, and how many programs the page made so far. */
const SHADER = `page.defaultView.sceneProgram ? page.defaultView.sceneProgram.source + " made " + page.defaultView.sceneState.programs : undefined`;

interface Scene {
  canvas: string;
  worker: string;
  frames: number;
  workerFrames: number;
  doubled: boolean;
  color: string;
  workerColor: string;
}

async function readScene(context: Context) {
  const [answer] = await context.tools.webviews(SCENE);
  const scene: Scene = JSON.parse(String(answer));
  return scene;
}

/** A Three.js scene on a kept canvas: one flat box filling the view, whose color `knot.ts` holds. */
const KNOT = `<script lang="ts">
  import { BoxGeometry, Mesh, MeshBasicMaterial, OrthographicCamera, Scene, WebGLRenderer } from "three";
  import { keep, keepCanvas, placeCanvas, renderLoop } from "vscode-svelte/page";

  import { KNOT_COLOR } from "./knot.ts";

  const canvas = keepCanvas("knot");
  canvas.id = "knot";
  const world = keep({
    key: "knot-world",
    create: () => {
      const renderer = new WebGLRenderer({ canvas, preserveDrawingBuffer: true });
      renderer.setSize(8, 8, false);
      const mesh = new Mesh(new BoxGeometry(4, 4, 1), new MeshBasicMaterial());
      const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
      camera.position.z = 5;
      return { renderer, camera, scene: new Scene().add(mesh), mesh, frames: 0 };
    },
    dispose: ({ renderer }) => renderer.dispose()
  });
  (window as unknown as { knotWorld: typeof world }).knotWorld = world;

  $effect(() =>
    renderLoop({
      key: "knot",
      frame: () => {
        world.frames += 1;
        world.mesh.material.color.setHex(KNOT_COLOR);
        world.renderer.render(world.scene, world.camera);
      }
    })
  );
</script>

<div {@attach placeCanvas(canvas)}></div>
`;

/** The Three.js scene, as one line: its canvas's mark, its frames, and the color of its middle pixel. */
const KNOT_READ = `(() => {
  const world = page.defaultView.knotWorld;
  const canvas = page.getElementById("knot");
  if (!world || !canvas) return undefined;
  const gl = world.renderer.getContext();
  const pixel = new Uint8Array(4);
  gl.readPixels(4, 4, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  return (canvas.matrixMark ?? "new") + " " + world.frames + " k" + pixel[0] + "-" + pixel[1];
})()`;

async function knotFrames(context: Context) {
  const [answer] = await context.tools.webviews(KNOT_READ);
  return Number(String(answer).split(" ")[1]);
}

export const graphicsCases: Case[] = [
  {
    change: "a Three.js scene whose color is edited while it renders on a kept canvas",
    async run(context) {
      await context.fixture.write({
        name: "entrypoints/page/knot.ts",
        text: "export const KNOT_COLOR = 0xff0000;\n"
      });
      await context.fixture.write({
        name: "entrypoints/page/Knot.svelte",
        text: KNOT
      });
      await openPage(context);
      await context.fixture.edit({
        name: "entrypoints/page/App.svelte",
        from: "<Scene />",
        to: "<Scene />\n<Knot />"
      });
      await context.fixture.edit({
        name: "entrypoints/page/App.svelte",
        from: 'import Scene from "./Scene.svelte";',
        to: 'import Knot from "./Knot.svelte";\n  import Scene from "./Scene.svelte";'
      });
      await context.webview({
        code: KNOT_READ,
        expected: "k255-0"
      });
      await context.tools.webviews(
        `page.getElementById("knot") ? (page.getElementById("knot").matrixMark = "kept") : undefined`
      );
      const before = await knotFrames(context);
      await context.fixture.write({
        name: "entrypoints/page/knot.ts",
        text: "export const KNOT_COLOR = 0x00ff00;\n"
      });
      await context.webview({
        code: KNOT_READ,
        expected: "k0-255"
      });
      const [answer] = await context.tools.webviews(KNOT_READ);
      const after = String(answer);
      const isKept = after.startsWith("kept ") && (await knotFrames(context)) > before;
      if (!isKept) {
        throw new Error(`the Three.js scene did not keep running: ${after}`);
      }
    }
  },
  {
    change: "graphics APIs in a page (probe)",
    async run(context) {
      await openPage(context);
      const [answer] = await context.tools.webviews(`page.getElementById("count") ? ${PROBE} : undefined`);
      console.log(`graphics probe: ${String(answer)}`);
      const probe: Record<string, unknown> = JSON.parse(String(answer));
      for (const api of ["canvas2d", "webgl", "webgl2"]) {
        if (probe[api] !== true) {
          throw new Error(`the page has no ${api}`);
        }
      }

      if (probe["offscreenWorker"] !== true) {
        throw new Error("a worker cannot draw into an OffscreenCanvas");
      }
    }
  },
  {
    change: "drawing code and a shader with a kept canvas, render loop and worker",
    async run(context) {
      await openPage(context);
      await context.webview({
        code: `page.getElementById("scene") ? "placed" : undefined`,
        expected: "placed"
      });
      await context.tools.webviews(
        `page.defaultView.sceneWorker ? (page.getElementById("scene").matrixMark = page.defaultView.sceneWorker.matrixMark = "kept") : undefined`
      );
      await context.webview({
        code: SCENE,
        expected: "c255-0"
      });
      const before = await readScene(context);
      await context.fixture.edit({
        name: "entrypoints/page/draw.ts",
        from: 'COLOR = "rgb(255 0 0)"',
        to: 'COLOR = "rgb(0 128 0)"'
      });
      await context.fixture.edit({
        name: "entrypoints/page/draw.ts",
        from: 'WORKER_COLOR = "rgb(255 0 0)"',
        to: 'WORKER_COLOR = "rgb(0 0 255)"'
      });
      await context.webview({
        code: SCENE,
        expected: "c0-128"
      });
      await context.webview({
        code: SCENE,
        expected: "w0-0"
      });
      await context.fixture.edit({
        name: "entrypoints/page/shade.frag",
        from: "shader-v1",
        to: "shader-v2"
      });
      await context.webview({
        code: SHADER,
        expected: "shader-v2 made 2"
      });
      await context.webview({
        code: `page.defaultView.sceneWasm`,
        expected: "42"
      });
      const after = await readScene(context);
      const isKept =
        after.canvas === "kept" &&
        after.worker === "kept" &&
        after.frames > before.frames &&
        after.workerFrames > before.workerFrames &&
        !after.doubled;
      if (!isKept) {
        throw new Error(
          `the scene did not keep running: ${JSON.stringify({
            before,
            after
          })}`
        );
      }
    }
  }
];
