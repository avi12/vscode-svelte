// `bun run test:vscode` runs this inside a throwaway VS Code, with `samples/` open
import assert from "node:assert/strict";

import { extensions, Uri, workspace } from "vscode";

import type { BadgesApi } from "@/utils/api.ts";

const EXTENSION_ID = "vscode-svelte-examples.markdown-badges";

/** The entry of the integration tests: it throws when one fails. */
export async function run() {
  const extension = extensions.getExtension<BadgesApi>(EXTENSION_ID);
  assert.ok(extension, `${EXTENSION_ID} is not installed`);
  const api = await extension.activate();

  const [folder] = workspace.workspaceFolders ?? [];
  assert.ok(folder, "The tests open the samples folder");
  const bytes = await workspace.fs.readFile(Uri.joinPath(folder.uri, "release-notes.md"));
  const expectedBadges = 3;
  assert.equal(api.countBadges(new TextDecoder().decode(bytes)), expectedBadges);
}
