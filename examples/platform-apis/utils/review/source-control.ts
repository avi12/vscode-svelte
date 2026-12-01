import { commands, Disposable, EventEmitter, scm, Uri, workspace } from "vscode";
import type { Memento } from "vscode";
import { createGuard } from "vscode-svelte/guard";
import * as zod from "zod/mini";

import { isCheckFile } from "@/utils/checks/check-files.ts";
import { COMMAND, SNAPSHOT_SCHEME, SOURCE_CONTROL } from "@/utils/ids.ts";

/** Where the snapshots are kept: each file's text by its URI. */
const SNAPSHOTS_KEY = "snapshots";

/** Guards what the workspace state holds: an earlier run stored it, so it is untyped data. */
const isSnapshots = createGuard(zod.record(zod.string(), zod.string()));

/** The URI that stands for the snapshot of `uri`; it keeps the path, so a diff highlights it alike. */
function snapshotUriOf(uri: Uri) {
  return uri.with({
    scheme: SNAPSHOT_SCHEME,
    query: uri.toString()
  });
}

/**
 * A source control provider without a repository: **Take Snapshot** remembers the open check files, and the view
 * lists those that differ since, with quick diffs in their gutters.
 */
export function createSnapshotControl(state: Memento) {
  const control = scm.createSourceControl(SOURCE_CONTROL, "Check Snapshots", workspace.workspaceFolders?.[0]?.uri);
  const group = control.createResourceGroup("changed", "Changed since the snapshot");
  const snapshotChanged = new EventEmitter<Uri>();

  function snapshots() {
    const stored: unknown = state.get(SNAPSHOTS_KEY);
    return isSnapshots(stored) ? stored : {};
  }

  function refresh() {
    const taken = snapshots();
    group.resourceStates = workspace.textDocuments
      .filter(document => {
        const text = taken[document.uri.toString()];
        return text !== undefined && text !== document.getText();
      })
      .map(({ uri }) => ({
        resourceUri: uri,
        command: {
          command: "vscode.diff",
          title: "Compare with the snapshot",
          arguments: [snapshotUriOf(uri), uri]
        }
      }));
    control.count = group.resourceStates.length;
  }

  async function take() {
    const open = workspace.textDocuments.filter(isCheckFile);
    const taken = Object.fromEntries(open.map(document => [document.uri.toString(), document.getText()]));
    await state.update(SNAPSHOTS_KEY, {
      ...snapshots(),
      ...taken
    });
    control.inputBox.value = "";
    for (const { uri } of open) {
      snapshotChanged.fire(snapshotUriOf(uri));
    }
    refresh();
  }

  control.inputBox.placeholder = "Press Ctrl+Enter to take a snapshot of the open check files";
  control.acceptInputCommand = {
    command: COMMAND.TAKE_SNAPSHOT,
    title: "Take Snapshot"
  };
  control.quickDiffProvider = {
    provideOriginalResource: uri => (uri.toString() in snapshots() ? snapshotUriOf(uri) : undefined)
  };
  refresh();
  return Disposable.from(
    control,
    snapshotChanged,
    workspace.registerTextDocumentContentProvider(SNAPSHOT_SCHEME, {
      onDidChange: snapshotChanged.event,
      provideTextDocumentContent: uri => snapshots()[Uri.parse(uri.query).toString()] ?? ""
    }),
    commands.registerCommand(COMMAND.TAKE_SNAPSHOT, take),
    workspace.onDidOpenTextDocument(refresh),
    workspace.onDidChangeTextDocument(refresh)
  );
}
