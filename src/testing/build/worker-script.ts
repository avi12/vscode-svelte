import * as z from "zod";

const EXPORT = "export default ";

/** The script of a page's built worker, whose file is a module that exports the text of it. */
export function workerScriptIn(file: string) {
  return z.string().parse(JSON.parse(file.slice(EXPORT.length).replace(/;\s*$/u, "")));
}
