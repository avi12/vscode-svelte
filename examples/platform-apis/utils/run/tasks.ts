import { CustomExecution, EventEmitter, Task, tasks, TaskScope } from "vscode";
import type { Pseudoterminal } from "vscode";

import { reportWorkspaceChecks } from "@/utils/checks/check-files.ts";
import { TASK_TYPE } from "@/utils/ids.ts";

/** Runs the task inside the extension: prints the report and closes, with no shell and no external program. */
function createReportRun() {
  const written = new EventEmitter<string>();
  const closed = new EventEmitter<number>();
  return {
    onDidWrite: written.event,
    onDidClose: closed.event,
    async open() {
      const { isPassing, lines } = await reportWorkspaceChecks();
      written.fire(`${lines.join("\r\n")}\r\n`);
      // The exit code: zero reports success
      closed.fire(isPassing ? 0 : 1);
    },
    close() {
      written.dispose();
      closed.dispose();
    }
  } satisfies Pseudoterminal;
}

function checksTask() {
  const execution = new CustomExecution(() => Promise.resolve(createReportRun()));
  return new Task({ type: TASK_TYPE }, TaskScope.Workspace, "Run checks", "Checks", execution);
}

/** Offers the task under **Tasks: Run Task**, and resolves the one a `tasks.json` names. */
export function registerCheckTasks() {
  return tasks.registerTaskProvider(TASK_TYPE, {
    provideTasks: () => [checksTask()],
    resolveTask: checksTask
  });
}
