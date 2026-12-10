// `window.withProgress` as an operation: what the task starts is owned by the operation, which a swap leaves running
// and which ends, with everything it holds, when the task settles

import { OperationKind } from "./kinds.ts";
import type { createOperations } from "./registry.ts";

const UNTITLED = "progress";

type ProgressOptions = { title?: string } | undefined;
type Task = (...given: unknown[]) => unknown;

/** What `live/operations/registry.cjs` answers, as far as this uses it */
type OperationsPort = Pick<ReturnType<typeof createOperations>, "open" | "run" | "endOperation">;

/** Makes the live `window.withProgress`. */
export function createWithProgress({
  operations,
  currentScope,
  generationOf,
  real
}: {
  operations: OperationsPort;
  currentScope: () => string | undefined;
  /** The running code's generation */
  generationOf: () => number;
  /** VS Code's `withProgress`, on its own `window` */
  real: (options: ProgressOptions, task: Task) => unknown;
}) {
  /**
   * Shows a progress, as an operation.
   * @param args - VS Code's own arguments
   */
  function withProgress(...[options, task]: [options: ProgressOptions, task: Task]) {
    const name = options?.title ?? UNTITLED;
    const scope = currentScope();
    const operation = operations.open({
      name,
      scope,
      generation: generationOf(),
      kind: OperationKind.PROGRESS
    });
    function end() {
      operations.endOperation(operation);
    }
    /**
     * Runs the task inside the operation.
     * @param given - The progress and the token
     */
    function inOperation(...given: unknown[]) {
      try {
        const result = operations.run({
          operation,
          task: () => task(...given)
        });
        Promise.resolve(result).then(end, end);
        return result;
      } catch (error) {
        end();
        throw error;
      }
    }
    try {
      return real(options, inOperation);
    } catch (error) {
      end();
      throw error;
    }
  }
  return withProgress;
}
