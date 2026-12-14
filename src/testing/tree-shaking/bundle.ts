// Bundles one import of the package the way a user's bundler does, to see what it pulls in
import { build } from "vite";

const ENTRY = "\0entry";
const EXTERNAL = [
  /^zod($|\/)/u,
  /^pade-ide-bridge/u,
  /^vscode$/u,
  /^svelte(\/|$)/u,
  /^vite$/u,
  /^typescript$/u,
  /\.svelte$/u,
  /^node:/u
];
const ASSET = /\.(?:css|svg|node|wasm)$/u;

/** The bundle of `import { name } from "<specifier>"` with the package's dependencies and `vscode` left out. */
export async function bundleOf({ specifier, name }: { specifier: string; name: string }) {
  const code = `import { ${name} } from "${specifier}"; globalThis.used = ${name};`;
  const built = await build({
    configFile: false,
    logLevel: "silent",
    plugins: [
      {
        name: "entry",
        resolveId: id => (id === ENTRY ? ENTRY : null),
        load(id) {
          if (id === ENTRY) {
            return code;
          }

          return ASSET.test(id) ? "export default ''" : null;
        }
      }
    ],
    build: {
      write: false,
      minify: true,
      ssr: true,
      rollupOptions: {
        input: ENTRY,
        external: EXTERNAL
      }
    },
    ssr: {
      noExternal: true
    }
  });
  const [bundle] = Array.isArray(built) ? built : [built];
  const output = bundle !== undefined && "output" in bundle ? bundle.output : [];
  const chunk = output.find(file => file.type === "chunk");
  const hasCode = chunk !== undefined && "code" in chunk;
  return {
    bytes: hasCode ? Buffer.byteLength(chunk.code) : 0,
    modules: hasCode ? Object.keys(chunk.modules).map(module => module.replaceAll("\\", "/")) : []
  };
}
