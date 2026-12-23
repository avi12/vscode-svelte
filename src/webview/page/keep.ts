// What a page keeps across hot swaps: a canvas, its WebGL context or GPU device, a worker, a render loop. A swap
// evaluates the edited module and its importers anew; what they keep here is found again instead of made twice

/** Where kept values live: a module evaluated anew finds them there. */
const KEPT_KEY: unique symbol = Symbol.for("vscode-svelte.kept");

/** Takes a kept value; a method, so a holder of any value fits the store, and the caller restores its type. */
interface Receiver<T> {
  take(value: T): void;
}

/** One kept value. */
interface Holder<T> {
  deps: readonly unknown[];
  give(receiver: Receiver<T>): void;
  release(): void;
}

/** A value to keep across hot swaps. */
export interface Keeping<T> {
  /** Names the value within the page; the same key finds it after a swap. */
  key: string;
  create(): T;
  /** What the value was made from, such as a shader's source; a change disposes it and creates it anew. */
  deps?: readonly unknown[];
  /** Frees what `create` made: a GPU resource, a worker, a listener. The latest code's `dispose` is the one called. */
  dispose?(value: T): void;
}

/** A render loop kept across hot swaps. */
export interface Looping {
  key: string;
  /** Draws one frame; a swap replaces it, and the loop keeps running, once. */
  frame(time: number): void;
}

function store() {
  const kept: typeof globalThis & { [KEPT_KEY]?: Map<string, Holder<never>> } = globalThis;
  kept[KEPT_KEY] ??= new Map();
  return kept[KEPT_KEY];
}

function isSame({ before, after }: { before: readonly unknown[]; after: readonly unknown[] }) {
  return before.length === after.length && before.every((dep, index) => Object.is(dep, after[index]));
}

/**
 * The value kept under `key`, made by `create` the first time and whenever `deps` change; a hot swap of the module
 * that calls this finds the same value, so a canvas, its context and the scene drawn into it keep running.
 */
export function keep<T>({ key, create, deps = [], dispose }: Keeping<T>) {
  const kept = store().get(key);
  if (
    kept &&
    isSame({
      before: kept.deps,
      after: deps
    })
  ) {
    const box: {
      found?: { value: T };
    } = {};
    kept.give({ take: value => (box.found = { value }) });

    if (box.found) {
      const { value } = box.found;
      if (dispose) {
        kept.release = () => dispose(value);
      }

      return value;
    }
  }

  kept?.release();
  const value = create();
  store().set(key, {
    deps,
    give: receiver => receiver.take(value),
    release: () => dispose?.(value)
  } satisfies Holder<T>);
  return value;
}

/** Disposes the value kept under `key` and forgets it, so the next `keep` creates it anew. */
export function release(key: string) {
  const kept = store().get(key);
  store().delete(key);
  kept?.release();
}

/** A canvas kept across hot swaps; place it in the page with {@link placeCanvas}. */
export function keepCanvas(key: string) {
  return keep({
    key: `canvas:${key}`,
    create: () => document.createElement("canvas"),
    dispose: canvas => canvas.remove()
  });
}

/**
 * Puts a kept canvas into `host`, and takes it out again on cleanup: a Svelte attachment
 * (`{@attach placeCanvas(canvas)}`), or a function to call with any element. The canvas, and its context, outlive
 * the component that shows it.
 */
export function placeCanvas(canvas: HTMLCanvasElement) {
  return (host: Element) => {
    host.append(canvas);
    return () => canvas.remove();
  };
}

interface Loop {
  frame(time: number): void;
  handle: number;
}

/**
 * Runs `frame` on every animation frame, one loop per key: a swap hands the running loop its new `frame`, so the
 * scene keeps its time and never draws twice. Returns the function that stops it, for a component's cleanup.
 */
export function renderLoop({ key, frame }: Looping) {
  const loop = keep<Loop>({
    key: `loop:${key}`,
    create: () => ({
      frame,
      handle: 0
    }),
    dispose: running => cancelAnimationFrame(running.handle)
  });
  loop.frame = frame;

  if (loop.handle === 0) {
    function tick(time: number) {
      loop.handle = requestAnimationFrame(tick);
      loop.frame(time);
    }
    loop.handle = requestAnimationFrame(tick);
  }

  return () => release(`loop:${key}`);
}

/** The `blob:` URL by which the module of each URL starts as a worker. */
const WORKER_URLS = /* @__PURE__ */ new Map<string, string>();

/**
 * The URL a worker of the module at `url` starts from. A webview may only start a worker of its own origin, which
 * neither the development server's nor the built page's files are, so it is a `blob:` URL that imports the module. A
 * module has one, since a shared worker is found by its URL.
 */
export function workerUrl(url: string | URL) {
  const module = new URL(url, location.href).href;
  const known = WORKER_URLS.get(module);
  if (known !== undefined) {
    return known;
  }

  const made = URL.createObjectURL(new Blob([`import ${JSON.stringify(module)};\n`], { type: "text/javascript" }));
  WORKER_URLS.set(module, made);
  return made;
}

/**
 * Starts a module worker from `url`, such as `new URL("./scene.worker.ts", import.meta.url)`, from another origin than
 * the page's. Keep it with {@link keep}, disposing it with `terminate`.
 */
export function startWorker(url: string | URL) {
  return new Worker(workerUrl(url), { type: "module" });
}
