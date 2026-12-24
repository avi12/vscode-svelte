// `vscode-web`'s transform, which makes what the server cannot make of a file by itself: every file but components, which
// are Svelte's. It all runs in the server compiler's thread for project settings, which is replaced once a module it
// loaded changes. A page's scripts come here before anything else, and most need no Vite, so what does is loaded late.
import { withoutDeferral } from "./deferred.ts";
import { settings } from "./settings.ts";
import { TYPESCRIPT, withoutTypes } from "./typescript.ts";
import { mayStartWorker, withBundledWorkers } from "./worker-starts.ts";

const SCRIPT = /\.[cm]?[jt]s$/u;

/** What `vscode-web` calls on each file it cannot compile itself. */
export async function transform({ id, source: written }: { id: string; source: string }) {
  const [file = id, query = ""] = id.split("?");
  const isScript = query === "" && SCRIPT.test(file);
  const source = isScript
    ? withoutDeferral({
        file,
        source: written
      })
    : written;
  const { hasPlugins, defines } = settings();
  // Installed scripts are finished ones, whatever the plugins
  const isFinished = isScript && (file.includes("/node_modules/") || (!hasPlugins && !mayStartWorker(source)));
  if (isFinished) {
    // Without an answer the server compiles the script itself, and says what is wrong with one that does not parse
    const code = TYPESCRIPT.test(file)
      ? withoutTypes({
          file,
          source,
          defines
        })
      : undefined;
    const isChanged = source !== written;
    return code === undefined && !isChanged ? undefined : { code: code ?? source };
  }

  const { compileWithVite } = await import("./compile.ts");
  const made = await compileWithVite({
    id,
    source
  });
  const isStarting = isScript && made?.code !== undefined;
  return isStarting
    ? {
        ...made,
        code: withBundledWorkers({
          code: made.code,
          file
        })
      }
    : made;
}
