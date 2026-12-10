// Watches the web runtime's sources, and names those whose contents changed, in batches
import { readdirSync, readFileSync, watch } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RUNTIME_FOLDER = fileURLToPath(new URL("../../runtime", import.meta.url));
/** The bootstrap runs in the window until it reloads. */
const BOOTSTRAP = "web/loader.cjs";
/** A module of the runtime; its tests and declarations are none. */
const SOURCE = /(?<!\.test|\.d)\.ts$/u;
const SETTLE_MILLISECONDS = 100;

function read(file: string) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function sources(folder: string) {
  return readdirSync(folder, {
    recursive: true,
    encoding: "utf8"
  }).filter(name => SOURCE.test(name));
}

/** Calls `onChanged` with the changed modules, by their installed paths from the runtime's folder. */
export function watchRuntime({
  folder = RUNTIME_FOLDER,
  onChanged,
  log
}: {
  folder?: string;
  onChanged: (modules: string[]) => void;
  log: (message: string) => void;
}) {
  const seen = new Map(sources(folder).map(name => [name, read(path.join(folder, name))]));
  let timer: NodeJS.Timeout | undefined;

  function report() {
    const changed = sources(folder).filter(name => {
      const text = read(path.join(folder, name));
      const isChanged = seen.get(name) !== text;
      seen.set(name, text);
      return isChanged;
    });
    const modules = changed.map(name => name.replaceAll("\\", "/").replace(SOURCE, ".cjs"));
    if (modules.includes(BOOTSTRAP)) {
      log("Pending until you reload the window: the changed web loader bootstrap");
    }

    const swapped = modules.filter(name => name !== BOOTSTRAP);
    if (swapped.length > 0) {
      onChanged(swapped);
    }
  }

  const watcher = watch(folder, { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(report, SETTLE_MILLISECONDS);
  });
  return () => {
    clearTimeout(timer);
    watcher.close();
  };
}
