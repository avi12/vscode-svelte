import { Disposable, Range, TestMessage, TestRunProfileKind, tests, workspace } from "vscode";
import type { CancellationToken, TestItem, TestRunRequest, TextDocument, Uri } from "vscode";

import { CHECK_FILES, checksOf, isCheckFile } from "@/utils/checks/check-files.ts";
import { isPassing } from "@/utils/checks/checks.ts";
import type { Check } from "@/utils/checks/checks.ts";
import { TEST_CONTROLLER } from "@/utils/ids.ts";

/** What a run profile is asked to run. */
interface Requested {
  request: TestRunRequest;
  token: CancellationToken;
}

/** The Test Explorer: a test per check, grouped by file and kept in step with edits. */
export function createCheckTests() {
  const controller = tests.createTestController(TEST_CONTROLLER, "Checks");
  const checks = new WeakMap<TestItem, Check>();

  function show(document: TextDocument) {
    if (!isCheckFile(document)) {
      return;
    }

    const { uri } = document;
    const file = controller.createTestItem(uri.toString(), workspace.asRelativePath(uri), uri);
    file.children.replace(
      checksOf(document).map(check => {
        const item = controller.createTestItem(`${file.id}:${check.line}`, check.text, uri);
        item.range = new Range(check.line, 0, check.line, 0);
        checks.set(item, check);
        return item;
      })
    );
    controller.items.add(file);
  }

  async function load(uri: Uri) {
    show(await workspace.openTextDocument(uri));
  }

  async function discover() {
    const files = await workspace.findFiles(CHECK_FILES);
    await Promise.all(files.map(load));
  }

  function run({ request, token }: Requested) {
    const testRun = controller.createTestRun(request);
    const queue = [...(request.include ?? Array.from(controller.items, ([, item]) => item))];
    // The queue grows with each file's checks as it is walked
    for (const item of queue) {
      if (token.isCancellationRequested) {
        break;
      }

      if (request.exclude?.includes(item) === true) {
        continue;
      }

      queue.push(...Array.from(item.children, ([, child]) => child));
      const check = checks.get(item);
      if (check === undefined) {
        continue;
      }

      if (isPassing(check)) {
        testRun.passed(item);
        continue;
      }

      testRun.failed(item, TestMessage.diff("The check does not hold", `${check.expected}`, `${check.actual}`));
    }
    testRun.end();
  }

  controller.createRunProfile(
    "Run",
    TestRunProfileKind.Run,
    (request, token) =>
      run({
        request,
        token
      }),
    true
  );
  controller.refreshHandler = discover;
  void discover();
  const watcher = workspace.createFileSystemWatcher(CHECK_FILES);
  return Disposable.from(
    controller,
    watcher,
    watcher.onDidCreate(load),
    watcher.onDidChange(load),
    watcher.onDidDelete(uri => controller.items.delete(uri.toString())),
    workspace.onDidChangeTextDocument(({ document }) => show(document))
  );
}
