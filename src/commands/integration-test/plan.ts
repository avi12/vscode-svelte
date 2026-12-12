// What `vscode-dev plan test` decides, in Rust: which runner the tests run in and with which arguments
import * as z from "zod";

import { runNative } from "#shared/native/native-run.ts";

const stringsSchema = z.array(z.string());
const compiledSchema = z.object({
  folder: z.string(),
  file: z.string()
});

const testPlanSchema = z.discriminatedUnion("mode", [
  /** A downloaded VS Code with a profile of its own. */
  z.object({
    mode: z.literal("desktop"),
    testsFile: z.string(),
    isTypescript: z.boolean(),
    compiled: compiledSchema,
    installArguments: stringsSchema,
    launchBefore: stringsSchema,
    launchAfter: stringsSchema,
    hasDependencies: z.boolean()
  }),
  /** `@vscode/test-cli`, which reads the configurations itself. */
  z.object({
    mode: z.literal("configured"),
    script: z.string(),
    args: stringsSchema
  }),
  /** `@vscode/test-web`, after the tests are compiled. */
  z.object({
    mode: z.literal("web"),
    testsFile: z.string(),
    compiled: compiledSchema,
    script: z.string(),
    args: stringsSchema
  })
]);

/** What `vscode-dev plan` answers. */
export type TestPlan = z.infer<typeof testPlanSchema>;

/** What the tests of the extension in `root` run in; throws what `vscode-dev` says is missing. */
export function planTests(request: {
  root: string;
  tests: string | undefined;
  version: string | undefined;
  workspace: string | undefined;
  args: readonly string[];
  isWeb: boolean;
}) {
  return runNative({
    args: ["plan", "test"],
    root: request.root,
    request,
    schema: testPlanSchema
  });
}
