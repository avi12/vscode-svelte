// `window.withProgress` as an operation: what the task starts is owned by the operation, which a swap leaves running
// and which ends, with everything it holds, when the task settles

import { OperationKind } from "./operations.ts";
import type { createOperations } from "./operations.ts";

const UNTITLED = "progress";

/** What `live/operations.cjs` answers, as far as this uses it */
type OperationsPort = Pick<ReturnType<typeof createOperations>, "open" | "run" | "endOperation">;

/**
 *
 */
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
  real: (...args: any[]) => any;
}) {
  /** @param args - VS Code's own arguments */
  function withProgress(
    ...[options, task]: [options: { title?: string } | undefined, task: (...args: unknown[]) => unknown]
  ) {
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
    /** @param given - The progress and the token */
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
