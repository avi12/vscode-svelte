// Edits of the modules the host entrypoints are made of
import { until } from "#matrix/lib/wait.ts";

import { status } from "./context.ts";
import type { WebCase } from "./context.ts";

export const moduleCases: WebCase[] = [
  {
    change: "web: a module two files away from the entrypoint",
    async run({ extension, tools }) {
      await extension.edit({
        name: "utils/label.ts",
        from: "label-v1",
        to: "label-v2"
      });
      await status({
        tools,
        expected: "entry-v1 label-v2"
      });
    }
  },
  {
    change: "web: a host entrypoint, its command registered again",
    async run({ extension, tools, log }) {
      await extension.edit({
        name: "entrypoints/status.ts",
        from: "entry-v1",
        to: "entry-v2"
      });
      await status({
        tools,
        expected: "entry-v2 label-v2"
      });
      const said = await log();
      if (said.includes("already exists")) {
        throw new Error("the command was registered twice");
      }
    }
  },
  {
    change: "web: a broken edit keeps the running version, and the fix applies",
    async run({ extension, tools, log }) {
      await extension.edit({
        name: "utils/label.ts",
        from: `parse("label-v2")`,
        to: `parse(`
      });
      await until({
        read: log,
        isMet: said => said.includes("Kept the running version of status")
      });
      await status({
        tools,
        expected: "label-v2"
      });
      await extension.edit({
        name: "utils/label.ts",
        from: `parse(`,
        to: `parse("label-v3")`
      });
      await status({
        tools,
        expected: "label-v3"
      });
    }
  },
  {
    change: "web: a Node builtin is refused by name",
    async run({ extension, tools, log }) {
      const before = await extension.read("utils/label.ts");
      await extension.write({
        name: "utils/label.ts",
        text: `export { sep as label } from "node:fs";\n`
      });
      await until({
        read: log,
        isMet: said => said.includes("node:fs, which the web extension host")
      });
      await extension.write({
        name: "utils/label.ts",
        text: before.replace("label-v3", "label-v4")
      });
      await status({
        tools,
        expected: "label-v4"
      });
    }
  },
  {
    change: "web: path and events are answered",
    async run({ extension, tools }) {
      const before = await extension.read("utils/label.ts");
      await extension.write({
        name: "utils/label.ts",
        text: `import { EventEmitter } from "node:events";
import path from "node:path";

export const label: string = String(new EventEmitter().emit("x")) + path.join("-", "builtins");
`
      });
      await status({
        tools,
        expected: "false-/builtins"
      });
      await extension.write({
        name: "utils/label.ts",
        text: before
      });
      await status({
        tools,
        expected: "label-v4"
      });
    }
  }
];
