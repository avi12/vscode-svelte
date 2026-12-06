// Registers the hook that strips types; `--import` of it makes a Node process run this package's `.ts` sources
import { register } from "node:module";

register("./typescript-hook.mjs", import.meta.url);
