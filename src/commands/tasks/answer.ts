// What the dev task answers and `vscode-dev` reads (`tasks/answer.rs`): the one definition on this side, which the shared
// fixtures in `tooling/contract/answer` are read against and which `dev-task.ts`'s answer must satisfy
import * as z from "zod";

const serverSchema = z.strictObject({
  name: z.string(),
  file: z.string()
});

const companionFilesSchema = z.strictObject({
  folder: z.string(),
  plan: z.string(),
  bundles: z.string(),
  assets: z.string(),
  list: z.string(),
  seeded: z.string(),
  active: z.string(),
  refreshSuffix: z.string(),
  proxyModule: z.string(),
  idCommands: z.strictObject({
    walkthroughs: z.array(z.string()),
    settings: z.array(z.string())
  })
});

const settingsSchema = z.strictObject({
  configFile: z.string(),
  pagesConfigFile: z.string(),
  hostConfigFile: z.string().nullable(),
  entrypointsFolder: z.string(),
  pageEntry: z.string(),
  folderEntries: z.array(z.string()),
  moduleExtensions: z.array(z.string()),
  publicFolder: z.string(),
  runtimeFolder: z.string(),
  companionFiles: companionFilesSchema,
  isLazyActivation: z.boolean(),
  signalFile: z.string(),
  reconfigureSignal: z.string(),
  replaceSignal: z.string(),
  servers: z.strictObject({
    host: serverSchema,
    pages: serverSchema,
    relay: serverSchema
  })
});

const pagesSchema = z.strictObject({
  command: z
    .strictObject({
      program: z.string(),
      arguments: z.array(z.string()),
      env: z.record(z.string(), z.string()),
      port: z.number()
    })
    .nullable()
});

/** What the dev task writes to the file `vscode-dev` names; `null` for a part that was not asked for or cannot be made. */
export const answerSchema = z.strictObject({
  config: z.looseObject({}),
  declarations: z.strictObject({ inputs: z.array(z.string()).nullable() }).nullable(),
  settings: settingsSchema,
  pages: pagesSchema.nullable(),
  loader: z
    .strictObject({
      main: z.string(),
      options: z.looseObject({})
    })
    .nullable()
});

/** What {@link answerSchema} parses. */
export type Answer = z.infer<typeof answerSchema>;
