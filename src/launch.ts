#!/usr/bin/env node
// The command line. It runs `cli.ts` with the types stripped by a hook, which the child Node processes the CLI and
// `vscode-dev` start inherit through NODE_OPTIONS: Node does not strip types under `node_modules`, where this package
// is installed. For the same reason the published package has this file and the hook's as `.mjs`
// (`scripts/release/bin-modules.ts` writes them)
import { register } from "node:module";

// The hook's files are named as this one is
const EXTENSION = import.meta.url.slice(import.meta.url.lastIndexOf("."));
const REGISTER_URL = new URL(`./register-typescript${EXTENSION}`, import.meta.url).href;
const existing = process.env["NODE_OPTIONS"];
process.env["NODE_OPTIONS"] = `${existing === undefined ? "" : `${existing} `}--import=${REGISTER_URL}`;

register(`./typescript-hook${EXTENSION}`, import.meta.url);
await import("./cli.ts");
