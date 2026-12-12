// What `vscode-dev plan package|publish` decides, in Rust: the `vsce` runs and what the plugins add to the VSIX
import * as z from "zod";

import { runNative } from "#shared/native/native-run.ts";

/** The `vsce` command a plan is for. */
export const PublishKind = {
  PACKAGE: "package",
  PUBLISH: "publish"
} as const;

const stringsSchema = z.array(z.string());

const publishPlanSchema = z.discriminatedUnion("mode", [
  /** One `vsce` run. */
  z.object({
    mode: z.literal("direct"),
    args: stringsSchema
  }),
  /** Packages into a folder of its own, adds the plugins, and copies the VSIX to `destination`. */
  z.object({
    mode: z.literal("package"),
    packageArguments: stringsSchema,
    pluginArguments: stringsSchema,
    destination: z.object({
      path: z.string(),
      isFile: z.boolean()
    })
  }),
  /** One VSIX per target, each published to each registry in order. `ovsx` reads its token from `OVSX_PAT` itself. */
  z.object({
    mode: z.literal("release"),
    isOpenVsxTokenNeeded: z.boolean(),
    releases: z.array(
      z.object({
        target: z.string().nullable(),
        packageArguments: stringsSchema,
        pluginArguments: stringsSchema,
        publishes: z.array(
          z.object({
            tool: z.enum(["vsce", "ovsx"]),
            before: stringsSchema,
            after: stringsSchema
          })
        )
      })
    )
  }),
  /** Packages and adds the plugins as above, then runs `vsce` with `before`, the VSIX and `after`. */
  z.object({
    mode: z.literal("publish"),
    packageArguments: stringsSchema,
    pluginArguments: stringsSchema,
    before: stringsSchema,
    after: stringsSchema
  })
]);

/** What `vscode-dev plan` answers. */
export type PublishPlan = z.infer<typeof publishPlanSchema>;

/** What `vscode-dev` decides for `kind`, given the plugins the build made. */
export function planPublication({
  kind,
  root,
  vsceArguments,
  plugins
}: {
  kind: (typeof PublishKind)[keyof typeof PublishKind];
  root: string;
  vsceArguments: readonly string[];
  plugins: readonly string[];
}) {
  return runNative({
    args: ["plan", kind],
    root,
    request: {
      root,
      vsceArguments,
      plugins
    },
    schema: publishPlanSchema
  });
}
