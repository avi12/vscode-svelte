// Writes `src/shared/engines/engines.generated.json`: which Chromium, Node and V8 each VS Code runs an extension on.
// It asks VS Code's own repository, Electron's and Node's release lists, so it needs the network and `check` leaves it
// out; run `bun run gen:engines` when a new VS Code moves to another Electron
import { writeFileSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

import { compareVersions } from "#runtime/shared/versions.ts";

const OUTPUT = path.resolve(import.meta.dirname, "../../src/shared/engines/engines.generated.json");
const VSCODE_RELEASES = "https://update.code.visualstudio.com/api/releases/stable";
const VSCODE_SOURCE = "https://raw.githubusercontent.com/microsoft/vscode";
const ELECTRON_RELEASES = "https://releases.electronjs.org/releases.json";
const NODE_RELEASES = "https://nodejs.org/dist/index.json";
/** The first VS Code that loads an ES module as `main`, the oldest this framework's extensions can name. */
const OLDEST = "1.100.0";
/** Names the commit a version was built from; a few versions have no tag. */
const VSCODE_BUILDS = "https://update.code.visualstudio.com/api/versions";
const NOT_FOUND = 404;
/** Node's changes between patches add no feature. */
const NODE_PARTS = 2;

const releasesSchema = z.array(z.string());
const electronSchema = z.array(
  z.looseObject({
    version: z.string(),
    chrome: z.string(),
    node: z.string()
  })
);
const nodeSchema = z.array(
  z.looseObject({
    version: z.string(),
    v8: z.string()
  })
);
const buildSchema = z.looseObject({ version: z.string() });
const nativeBuildSchema = z.looseObject({ nativeBuild: z.optional(z.looseObject({ target: z.string() })) });

/** One VS Code version whose engines differ from those of the version before it. */
interface Row {
  vscode: string;
  chromium: number;
  node: string;
  remoteV8: number;
}

async function textOf(url: string) {
  const response = await fetch(url);
  if (response.status === NOT_FOUND) {
    return undefined;
  }

  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`);
  }

  return response.text();
}

async function jsonOf<Schema extends z.ZodType>({ url, schema }: { url: string; schema: Schema }) {
  return schema.parse(JSON.parse((await textOf(url)) ?? "null"));
}

/** What VS Code's source is asked for: a version's tag, or its commit. */
async function sourceOf(version: string) {
  if ((await textOf(`${VSCODE_SOURCE}/${version}/package.json`)) !== undefined) {
    return version;
  }

  const build = await jsonOf({
    url: `${VSCODE_BUILDS}/${version}/win32-x64-archive/stable`,
    schema: buildSchema
  });
  return build.version;
}

/** The version of the runtime a folder of VS Code's source builds its native modules for. */
async function runtimeOf({ source, folder }: { source: string; folder: string }) {
  const settings = await textOf(`${VSCODE_SOURCE}/${source}/${folder}.npmrc`);
  const target = /^target="?([\d.]+)"?/mu.exec(settings ?? "")?.[1];
  if (target !== undefined) {
    return target;
  }

  const { nativeBuild } = await jsonOf({
    url: `${VSCODE_SOURCE}/${source}/${folder}package.json`,
    schema: nativeBuildSchema
  });
  if (nativeBuild === undefined) {
    throw new Error(`VS Code ${source} does not say in ${folder}package.json which runtime it builds for`);
  }

  return nativeBuild.target;
}

/** The versions, the oldest first. */
function sortedVersions(versions: readonly string[]) {
  return versions.toSorted((version, other) =>
    compareVersions({
      version,
      other
    })
  );
}

/** The Chrome version that shipped a V8: V8 13.8 is Chrome 138's. */
function chromeOfV8(version: string) {
  const [major = "", minor = ""] = version.split(".");
  return Number(`${major}${minor}`);
}

const versions = sortedVersions(
  await jsonOf({
    url: VSCODE_RELEASES,
    schema: releasesSchema
  })
);
const electrons = new Map(
  (
    await jsonOf({
      url: ELECTRON_RELEASES,
      schema: electronSchema
    })
  ).map(release => [release.version, release])
);
const nodes = new Map(
  (
    await jsonOf({
      url: NODE_RELEASES,
      schema: nodeSchema
    })
  ).map(({ version, v8 }) => [version.slice(1), v8])
);

const rows: Row[] = await Promise.all(
  versions.slice(versions.indexOf(OLDEST)).map(async vscode => {
    const source = await sourceOf(vscode);
    const electron = electrons.get(
      await runtimeOf({
        source,
        folder: ""
      })
    );
    const remoteNode = await runtimeOf({
      source,
      folder: "remote/"
    });
    const remoteV8 = nodes.get(remoteNode);
    if (electron === undefined || remoteV8 === undefined) {
      throw new Error(`The release lists lack the Electron or the Node of VS Code ${vscode}`);
    }

    const [oldest = remoteNode] = sortedVersions([electron.node, remoteNode]);
    return {
      vscode,
      chromium: Number.parseInt(electron.chrome, 10),
      node: oldest.split(".").slice(0, NODE_PARTS).join("."),
      remoteV8: chromeOfV8(remoteV8)
    };
  })
);
const changes = rows.filter((row, index) => {
  const before = rows[index - 1];
  return row.chromium !== before?.chromium || row.node !== before.node || row.remoteV8 !== before.remoteV8;
});
/** One line for each change, as the formatter writes it. */
const lines = changes.map(row => {
  const members = Object.entries(row).map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`);
  return `  { ${members.join(", ")} }`;
});
writeFileSync(OUTPUT, `[\n${lines.join(",\n")}\n]\n`);
