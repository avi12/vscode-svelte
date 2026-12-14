// One entrypoint per `define*` function: added, edited and removed, with what its registration ran last
import type { Case } from "#matrix/cases/context.ts";
import type { Path } from "#matrix/cases/context.ts";
import { marked } from "#matrix/cases/reads.ts";

export interface Defined {
  /** The `define*` function. */
  define: string;
  /** Its argument, which says `mark(NAME, VERSION)` once what it registers runs. */
  body: string;
  /** The names `body` takes from `vscode`. */
  uses?: string;
  /** Code that makes VS Code run what is registered, where registering does not. */
  trigger?: string;
  /** What the manifest must contribute for VS Code to take the registration. */
  contributes?: {
    path: Path;
    value: unknown;
  };
}

const VERSION = "defined-v1";

function moduleOf({ define, body, uses }: Defined) {
  const imports = uses === undefined ? "" : `import { ${uses} } from "vscode";\n`;
  return `${imports}import { ${define} } from "vscode-svelte/entrypoints";

import { mark } from "@/utils/trace.ts";

const ran = () => mark("${define}", "${VERSION}");

export default ${define}(${body});
`;
}

export function defineCase(defined: Defined) {
  const { define, trigger, contributes } = defined;
  const name = `entrypoints/${define.toLowerCase()}.ts`;
  return {
    change: define,
    async run(context) {
      if (contributes) {
        await context.fixture.set(contributes);
      }

      async function ranAs(version: string) {
        const run = trigger === undefined ? "" : `await (async () => { ${trigger} })().catch(() => {});`;
        await context.host({
          code: `${run} ${marked(define)}`,
          expected: version
        });
      }

      await context.fixture.write({
        name,
        text: moduleOf(defined)
      });
      await ranAs(VERSION);
      const edited = VERSION.replace("v1", "v2");
      await context.fixture.edit({
        name,
        from: VERSION,
        to: edited
      });
      await ranAs(edited);
      await context.fixture.remove(name);
    }
  } satisfies Case;
}
