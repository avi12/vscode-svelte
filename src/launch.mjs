#!/usr/bin/env node
// The command line. It runs `src/cli.ts` with the types stripped by a hook, which the child Node processes the CLI and
// `vscode-dev` start inherit through NODE_OPTIONS: Node does not strip types under `node_modules`, where this package
// is installed
import { register } from "node:module";

const REGISTER_URL = new URL("./register-typescript.mjs", import.meta.url).href;
const existing = process.env["NODE_OPTIONS"];
process.env["NODE_OPTIONS"] = `${existing === undefined ? "" : `${existing} `}--import=${REGISTER_URL}`;

register("./typescript-hook.mjs", import.meta.url);
await import("./cli.ts");
