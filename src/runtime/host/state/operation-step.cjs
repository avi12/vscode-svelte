// @ts-check
// The operation half of a generation's pure step: what a stop leaves running, and what happens as each operation settles.
// `generation-step.cjs` delegates here and spreads these names into its own `Effect` and `GenerationEvent`
"use strict";

/** How long an operation may outlive its generation before it is cut off, unless the project says otherwise. */
const MILLISECONDS_PER_SECOND = 1000;

/** What happened to an operation of a generation. */
const OperationEvent = Object.freeze({
  OPERATION_OPEN: "operation-open",
  OPERATION_SETTLED: "operation-settled",
  OPERATION_EXPIRED: "operation-expired"
});

/** What a line of the report says. Must match `Report` of `session/report/model.rs`. */
const ReportEvent = Object.freeze(
  /** @type {const} */ ({
    SWAPPED: "swapped",
    SETTLED: "settled",
    CUT_OFF: "cut_off"
  })
);

/** What an operation asks of the shell. */
const OperationEffect = Object.freeze({
  OPERATION_OPEN: "operation-open",
  OPERATION_CLOSE: "operation-close",
  DEFER_DEACTIVATE: "defer-deactivate",
  LOG: "log"
});

/**
 * What the registry of in-flight operations (`live/operations.cjs`) gives the host.
 * @typedef {object} OperationView
 * @property {string} id Unique among the open operations.
 * @property {string} name What the operation is called, as the dev sees it.
 * @property {string} scope The entrypoint that started it.
 * @property {number} generation The generation that started it.
 * @property {string} kind What sort of work it is (a closed set owned by the registry: an invocation of a command, event,
 *   provider, task or request handler; progress; detached; a resource).
 * @property {string} origin What started it, such as `command.sync`.
 * @property {number} startedAt When it started, in epoch milliseconds.
 * @property {number | undefined} [cutOffMinutes] The bound it ran past, when that is what ended it.
 */
/**
 * @typedef {object} OperationsPort
 * @property {(scope: string) => OperationView[]} running The open operations of an entrypoint.
 * @property {(scope: string, callback: (operation: OperationView) => void) => () => void} onSettled Calls back for each
 *   operation of `scope` that settles; the answer stops listening.
 * @property {(operation: { id: string }) => void} [end] Ends one that settled.
 * @property {(parts: { scope: string, generation: number, next: number }) => void} [swapped] A generation was swapped out.
 */
/** @typedef {Pick<OperationView, "id" | "name" | "kind" | "origin" | "startedAt">} OperationInfo */
/**
 * @typedef {object} OperationState
 * @property {OperationInfo[] | undefined} [operations] The generation's operations that have not settled.
 * @property {boolean | undefined} [isDeactivateDeferred] Whether the old module's `deactivate` waits for the last one.
 */

/**
 * @param {string} name
 * @returns {string}
 */
function describeFinished(name) {
  return `Operation "${name}" finished; old module released`;
}

/**
 * @param {{ name: string, minutes: number | undefined }} parts
 * @returns {string}
 */
function describeCutOff({ name, minutes }) {
  return `Cut off operation "${name}" after ${minutes} minutes; it ran past maxOperationMinutes`;
}

/**
 * @param {{ operations: OperationInfo[], now: number }} parts
 * @returns {string | undefined} The line a swap adds when operations outlive their old module, else nothing
 */
function describeStillRunning({ operations, now }) {
  if (operations.length === 0) {
    return undefined;
  }

  const listed = operations.map(({ name, kind, origin, startedAt }) => {
    const seconds = Math.max(0, Math.round((now - startedAt) / MILLISECONDS_PER_SECOND));
    return `"${name}" (${kind}, started by ${origin}, ${seconds} s)`;
  });
  const noun = operations.length === 1 ? "operation" : "operations";
  return `Swapped; ${operations.length} ${noun} still running: ${listed.join(", ")}`;
}

/** @param {OperationState} state */
function openOf({ operations = [] }) {
  return operations;
}

/**
 * @param {{ state: OperationState, isForced?: boolean | undefined }} parts `isForced`: the extension is shutting down, so nothing is kept alive
 * @returns {boolean} Whether a stop must leave the old module's `deactivate` for later
 */
function mustDefer({ state, isForced = false }) {
  return !isForced && openOf(state).length > 0;
}

/**
 * What a settled (or cut off) operation leaves to do: close it, and release the old module after the last one.
 * @param {{ state: OperationState & { phase?: string | undefined }, operation: OperationInfo }} parts
 * @returns {{ state: OperationState, effects: import("./generation-step.cjs").EffectData[] }}
 */
function settle({ state, operation }) {
  const operations = openOf(state).filter(({ id }) => id !== operation.id);
  const isReleased = operations.length === 0 && state.isDeactivateDeferred === true;
  return {
    state: {
      ...state,
      operations,
      isDeactivateDeferred: isReleased ? false : state.isDeactivateDeferred === true
    },
    effects: [
      {
        type: OperationEffect.OPERATION_CLOSE,
        operation
      },
      ...(isReleased
        ? [
            {
              type: OperationEffect.DEFER_DEACTIVATE,
              onError: "The deferred deactivate() threw; the new generation is unaffected"
            },
            {
              type: OperationEffect.LOG,
              message: describeFinished(operation.name)
            }
          ]
        : [])
    ]
  };
}

/**
 * @template {{ phase?: string | undefined }} S
 * @param {{ state: S & OperationState, event: { type: string, operation?: OperationInfo, operationId?: string, minutes?: number } }} parts
 * @returns {{ state: S & OperationState, effects: import("./generation-step.cjs").EffectData[] }} A refusal-free step: an
 *   event about an operation the generation does not hold changes nothing
 */
function stepOperation({ state, event }) {
  const { operation, operationId } = event;
  const known = openOf(state).find(({ id }) => id === (operation?.id ?? operationId));
  if (event.type === OperationEvent.OPERATION_OPEN) {
    if (operation === undefined || known !== undefined) {
      return {
        state,
        effects: []
      };
    }

    return {
      state: {
        ...state,
        operations: [...openOf(state), operation]
      },
      effects: [
        {
          type: OperationEffect.OPERATION_OPEN,
          operation
        }
      ]
    };
  }

  if (known === undefined) {
    return {
      state,
      effects: []
    };
  }

  const settled = settle({
    state,
    operation: known
  });
  if (event.type === OperationEvent.OPERATION_SETTLED) {
    return {
      state: {
        ...state,
        ...settled.state
      },
      effects: settled.effects
    };
  }

  return {
    state: {
      ...state,
      ...settled.state
    },
    effects: [
      {
        type: OperationEffect.LOG,
        message: describeCutOff({
          name: known.name,
          minutes: event.minutes
        })
      },
      ...settled.effects
    ]
  };
}

module.exports = {
  ReportEvent,
  MILLISECONDS_PER_SECOND,
  OperationEvent,
  OperationEffect,
  describeCutOff,
  describeFinished,
  describeStillRunning,
  mustDefer,
  stepOperation
};
