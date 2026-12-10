// Registers the hook that strips types; `--import` of it makes a Node process run this package's `.ts` sources
import { register } from "node:module";

register(`./typescript-hook${import.meta.url.slice(import.meta.url.lastIndexOf("."))}`, import.meta.url);
