// What the package's web entry points really expose, read through the type checker, so a row cannot claim a name
// that is not there
import { fileURLToPath } from "node:url";

import typescript from "typescript";

/** Where a claim starts: the entry module, and the function whose result is walked, if it is not the module. */
const SURFACE = {
  web: {
    module: "#web/web.ts",
    factory: "createWeb"
  },
  page: {
    module: "#web/page/page.ts",
    factory: "connectWeb"
  },
  window: {
    module: "#webview/window/window.ts",
    factory: null
  }
} as const;

type Surface = keyof typeof SURFACE;

function isSurface(name: string): name is Surface {
  return Object.hasOwn(SURFACE, name);
}

/** Answers whether a claim such as `web.chrome.tabs.query` names something exported. */
export function createExportCheck() {
  const files = new Map(
    Object.entries(SURFACE).map(([name, { module }]) => [name, fileURLToPath(new URL(import.meta.resolve(module)))])
  );
  const program = typescript.createProgram([...files.values()], {
    allowImportingTsExtensions: true,
    noEmit: true,
    strict: true,
    skipLibCheck: true,
    module: typescript.ModuleKind.NodeNext,
    moduleResolution: typescript.ModuleResolutionKind.NodeNext,
    target: typescript.ScriptTarget.ESNext,
    types: ["node", "vscode"]
  });
  const checker = program.getTypeChecker();

  function rootType({ surface, names }: { surface: Surface; names: string[] }) {
    const source = program.getSourceFile(files.get(surface) ?? "");
    const moduleSymbol = source && checker.getSymbolAtLocation(source);
    if (!source || !moduleSymbol) {
      return null;
    }

    const { factory } = SURFACE[surface];
    const first = factory ?? names.shift();
    const found = checker.getExportsOfModule(moduleSymbol).find(symbol => symbol.name === first);
    if (!found) {
      return null;
    }

    const symbol = found.flags & typescript.SymbolFlags.Alias ? checker.getAliasedSymbol(found) : found;
    const type = checker.getTypeOfSymbolAtLocation(symbol, source);
    return factory === null ? type : (type.getCallSignatures()[0]?.getReturnType() ?? null);
  }

  return function isExported(claim: string) {
    const [surface = "", ...names] = claim.split(".");
    if (!isSurface(surface)) {
      return false;
    }

    let type = rootType({
      surface,
      names
    });
    for (const name of names) {
      const property = type?.getProperty(name);
      type = property ? checker.getTypeOfSymbol(property) : null;
    }

    return type !== null;
  };
}
