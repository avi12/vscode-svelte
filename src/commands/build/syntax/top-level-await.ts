// Top-level `await` in a bundle that is no ES module, which has none. Rolldown refuses to write one. It writes an ES
// module of the same graph, where each module with an `await` is a function that whoever imports it waits for, and that
// one file has no `await` of its own to refuse, or a single one around the whole of it
import path from "node:path";

import type { InlineConfig, Logger, Plugin, ResolvedConfig, Rolldown } from "vite";
import * as z from "zod";

import { ModuleFormat } from "#commands/build/format.ts";
import { readManifest } from "#shared/manifest/manifest.ts";
import type { Vite } from "#shared/vite/own-vite.ts";

/** How Rolldown says that a module's top-level `await` does not fit the format. */
const REFUSAL = "INVALID_TLA_FORMAT";
const LOADER_ID = "\0vscode-svelte:es-bundle-loader.js";

const refusalSchema = z.looseObject({ errors: z.array(z.looseObject({ code: z.string().optional() })) });
const builtSchema = z.tuple([
  z.looseObject({
    output: z.tuple(
      [
        z.looseObject({
          fileName: z.string(),
          code: z.string(),
          map: z.looseObject({ mappings: z.string() }).nullish()
        })
      ],
      z.unknown()
    )
  })
]);
const packageSchema = z.looseObject({ type: z.string().optional() });

/** The two things that the passes of a build differ in. */
interface Output {
  format: ModuleFormat;
  /** The module it starts from. */
  input: string;
}

/** What {@link buildAwaiting} runs. */
interface AwaitingBuild extends Output {
  vite: Vite;
  /** The extension folder. */
  root: string;
  /** The options of a build of one file. */
  optionsFor: (output: Output) => InlineConfig;
  /**
   * Whether what loads the bundle reads its exports, which it then has at once: only what the entry imports by
   * `import()` may await something. Otherwise the entry itself may too.
   */
  hasExports: boolean;
}

/** What a build goes by that the project's own configuration may have set. */
type Settings = Pick<ResolvedConfig["build"], "minify" | "sourcemap" | "target"> & {
  output: ResolvedConfig["build"]["rolldownOptions"]["output"];
};

/** What {@link attempt} learns of a build. */
interface Found {
  settings?: Settings;
  logger?: Logger;
}

/** What the options of the output do to the finished file, so only the last pass may do it. */
const FINISHING: ReadonlySet<string> = new Set([
  "banner",
  "footer",
  "intro",
  "minify",
  "outro",
  "plugins",
  "postBanner",
  "postFooter",
  "sourcemapBaseUrl",
  "sourcemapPathTransform"
] satisfies (keyof Rolldown.OutputOptions)[]);
/** The hooks of a plugin that find that file written. */
const FINISHING_HOOKS = ["writeBundle", "closeBundle"] as const;
/** The plugins of Vite itself, which every pass has. */
const VITE_PLUGIN = /^vite:/u;

/** Notes the settings a build ends up with, and holds back what it logs as an error until that is known to be one. */
function attempt(vite: Vite) {
  const held: Parameters<Logger["error"]>[] = [];
  const found: Found = {};
  return {
    found,
    plugin: {
      name: "vscode-svelte:top-level-await",
      config({ customLogger, logLevel }) {
        const logger = customLogger ?? vite.createLogger(logLevel);
        found.logger = logger;
        return {
          customLogger: {
            ...logger,
            error: (...parts) => held.push(parts)
          }
        };
      },
      configResolved({
        build: {
          minify,
          sourcemap,
          target,
          rolldownOptions: { output }
        }
      }) {
        found.settings = {
          minify,
          sourcemap,
          target,
          output
        };
      }
    } satisfies Plugin,
    release() {
      for (const parts of held) {
        found.logger?.error(...parts);
      }
    }
  };
}

function withoutFinish(output: Rolldown.OutputOptions) {
  return Object.fromEntries(Object.entries(output).filter(([name]) => !FINISHING.has(name)));
}

/** Leaves what a project does to the finished file to a later pass: `plugins` are its plugins for that one. */
function unfinished() {
  const plugins: Plugin[] = [];
  return {
    plugins,
    plugin: {
      name: "vscode-svelte:unfinished",
      configResolved({ build: { rolldownOptions }, plugins: resolved }) {
        const { output = {} } = rolldownOptions;
        rolldownOptions.output = Array.isArray(output) ? output.map(withoutFinish) : withoutFinish(output);
        for (const plugin of resolved) {
          const { name } = plugin;
          const hooks = FINISHING_HOOKS.filter(hook => plugin[hook] !== undefined && !VITE_PLUGIN.test(name));
          for (const hook of hooks) {
            plugins.push({
              name,
              [hook]: plugin[hook]
            });
            Object.assign(plugin, { [hook]: undefined });
          }
        }
      }
    } satisfies Plugin
  };
}

/** Whether a build failed because its format has no top-level `await`. */
export function isAwaitRefusal(error: unknown) {
  const { data } = refusalSchema.safeParse(error);
  return data?.errors.some(({ code }) => code === REFUSAL) === true;
}

/** The ES module that stands for a whole graph. */
interface BundledModule {
  id: string;
  code: string;
  /** Its source map as JSON, if the build makes one. */
  map: string | null;
}

/** Answers the bundle, whose imports all stay as they are: what they name was left out of it on purpose. */
function bundlePlugin({ id: bundle, code, map }: BundledModule) {
  return {
    name: "vscode-svelte:es-bundle",
    enforce: "pre",
    resolveId: id =>
      id === bundle
        ? id
        : {
            id,
            external: true
          },
    load: id =>
      id === bundle
        ? {
            code,
            map
          }
        : undefined
  } satisfies Plugin;
}

/** Imports the entry by `import()`, so an `await` at its top level is one inside a function of the bundle. */
function loaderPlugin(entry: string) {
  return {
    name: "vscode-svelte:es-bundle-loader",
    enforce: "pre",
    resolveId: id => (id === LOADER_ID ? id : undefined),
    load: id => (id === LOADER_ID ? `import(${JSON.stringify(entry.replaceAll("\\", "/"))});\n` : undefined)
  } satisfies Plugin;
}

/** Runs a build in its format, whether or not a module of it awaits something at its top level. */
export async function buildAwaiting({ vite, root, format, input, optionsFor, hasExports }: AwaitingBuild) {
  const options = optionsFor({
    format,
    input
  });
  const first = attempt(vite);
  try {
    const built = await vite.build({
      ...options,
      plugins: [...(options.plugins ?? []), first.plugin]
    });
    // Those of the project's plugins, which stopped nothing
    first.release();
    return built;
  } catch (error) {
    if (!isAwaitRefusal(error)) {
      first.release();
      throw error;
    }
  }

  const {
    build,
    plugins = [],
    ...rest
  } = optionsFor({
    format: ModuleFormat.ES,
    input: hasExports ? input : LOADER_ID
  });
  const second = unfinished();
  const built = await vite.build({
    ...rest,
    // The refused build has said what there was to warn of
    logLevel: "error",
    plugins: [...plugins, loaderPlugin(input), second.plugin],
    build: {
      ...build,
      minify: false
    }
  });
  const [{ output }] = builtSchema.parse([built].flat());
  const [{ fileName, code, map }] = output;
  const { type } = readManifest({
    folder: root,
    schema: packageSchema
  });
  // A file beside the bundle, though it is never written: its source map names the sources from there. The ending says
  // what kind of module it is, which decides what a default import of CommonJS reads
  const bundle = path
    .resolve(root, build?.outDir ?? "", `${fileName}${type === "module" ? ".mjs" : ".js"}`)
    .replaceAll("\\", "/");
  const again = optionsFor({
    format,
    input: bundle
  });
  const { output: finish, ...settings } = first.found.settings ?? {};
  return vite.build({
    ...again,
    configFile: false,
    plugins: [
      bundlePlugin({
        id: bundle,
        code,
        map: map ? JSON.stringify(map) : null
      }),
      ...second.plugins
    ],
    build: {
      ...again.build,
      ...settings,
      rollupOptions: {
        ...again.build?.rollupOptions,
        output: finish ?? {}
      }
    }
  });
}
