// @ts-check
// `window.withProgress` as an operation: what the task starts is owned by the operation, which a swap leaves running
// and which ends, with everything it holds, when the task settles
"use strict";
const { OperationKind } = require("./operations.cjs");
const UNTITLED = "progress";

/** @typedef {Pick<ReturnType<typeof import("./operations.cjs").createOperations>, "open" | "run" | "endOperation">} OperationsPort What `live/operations.cjs` answers, as far as this uses it */

/**
 * @param {object} parts
 * @param {OperationsPort} parts.operations
 * @param {() => string | undefined} parts.currentScope
 * @param {() => number} parts.generationOf  The running code's generation
 * @param {(...args: any[]) => any} parts.real  VS Code's `withProgress`, on its own `window`
 */
function createWithProgress({ operations, currentScope, generationOf, real }) {
  /** @param {[options: { title?: string } | undefined, task: (...args: any[]) => any]} args VS Code's own arguments */
  function withProgress(...[options, task]) {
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
    /** @param {unknown[]} given The progress and the token */
    function inOperation(...given) {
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

module.exports = { createWithProgress };
