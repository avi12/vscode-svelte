import type { Plugin } from "vite";
import * as z from "zod";

import { projectFile } from "#shared/vite/project-files.ts";

import { fileOfModule, STYLESHEET } from "./stylesheet.ts";

/** What the bundler throws, as far as a refusal of the minifier goes. */
const refusalSchema = z.object({
  errors: z.array(
    z.object({
      message: z.string().regex(/css minify\]/u),
      source: z.string(),
      loc: z.object({ line: z.number() })
    })
  )
});

/**
 * For a project that turns the CSS minifier on: names the stylesheet that the minifier refuses, which Vite gives it as
 * one text with the page's others.
 */
export function minifierErrors(root: string) {
  const sheets = new Map<string, string>();
  let isMinified = false;
  return {
    plugin: {
      name: "vscode-svelte:minifier-errors",
      configResolved({ build }) {
        isMinified = Boolean(build.cssMinify);
      },
      transform: {
        filter: {
          id: STYLESHEET
        },
        handler(code, id) {
          if (isMinified) {
            sheets.set(id, code);
          }
        }
      }
    } satisfies Plugin,
    /** `error` with the stylesheet and the option in its message, or as it is when it is about something else. */
    explain(error: unknown) {
      const { data } = z.safeParse(refusalSchema, error);
      const [refusal] = data?.errors ?? [];
      if (refusal === undefined) {
        return error;
      }

      const line = refusal.source.split("\n")[refusal.loc.line - 1]?.trim() ?? "";
      const files = [...sheets]
        .filter(([, code]) => code.includes(line))
        .map(([id]) =>
          projectFile({
            root,
            id: fileOfModule(id)
          })
        );
      const [reason] = refusal.message.split("\n");
      return new Error(
        [
          `The CSS minifier refuses ${files.length > 0 ? files.join(" or ") : "a stylesheet"}: ${reason}`,
          `  ${line}`,
          "If browsers take this CSS, leave build.cssMinify out of the pages' Vite config, or set it to false"
        ].join("\n"),
        { cause: error }
      );
    }
  };
}
