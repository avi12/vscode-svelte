// @ts-check
// `window.withProgress` as an operation: what the task starts is owned by the operation, which a swap leaves running
// and which ends, with everything it holds, when the task settles
"use strict";
const { invoke } = require("./invocations.cjs");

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
  /** @param {{ title?: string } | undefined} options @param {(...args: any[]) => any} task */
  function withProgress(options, task) {
    const name = options?.title ?? UNTITLED;
    const scope = currentScope();
    const operation = operations.open({
      name,
      scope,
      generation: generationOf(),
      kind: OperationKind.PROGRESS
    });
    const end = () => operations.endOperation(operation);
    /** @param {unknown} progress @param {unknown} token */
    function inOperation(progress, token) {
      try {
        const result = operations.run({
          operation,
          task: () =>
            invoke({
              label: name,
              scope,
              isOperation: true,
              task: () => task(progress, token)
            })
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
