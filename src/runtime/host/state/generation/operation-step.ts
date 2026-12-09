// The operation half of a generation's pure step: what a stop leaves running, and what happens as each operation settles.
// `generation/step.cjs` delegates here and spreads these names into its own `Effect` and `GenerationEvent`

/** How long an operation may outlive its generation before it is cut off, unless the project says otherwise. */

export const MILLISECONDS_PER_SECOND = 1000;

/** What happened to an operation of a generation. */
export const OperationEvent = Object.freeze({
  OPERATION_OPEN: "operation-open",
  OPERATION_SETTLED: "operation-settled",
  OPERATION_EXPIRED: "operation-expired"
});

/** What a line of the report says. Must match `Report` of `session/report/model.rs`. */
export const ReportEvent = Object.freeze({
  SWAPPED: "swapped",
  SETTLED: "settled",
  CUT_OFF: "cut_off"
} as const);

/** What an operation asks of the shell. */
export const OperationEffect = Object.freeze({
  OPERATION_OPEN: "operation-open",
  OPERATION_CLOSE: "operation-close",
  DEFER_DEACTIVATE: "defer-deactivate",
  LOG: "log"
});

/** What the registry of in-flight operations (`live/operations/registry.cjs`) gives the host. */
interface OperationView {
  /** Unique among the open operations. */
  id: string;
  /** What the operation is called, as the dev sees it. */
  name: string;
  /** The entrypoint that started it. */
  scope: string;
  /** The generation that started it. */
  generation: number;
  /**
   * What sort of work it is (a closed set owned by the registry: an invocation of a command, event,
   * provider, task or request handler; progress; detached; a resource).
   */
  kind: string;
  /** What started it, such as `command.sync`. */
  origin: string;
  /** When it started, in epoch milliseconds. */
  startedAt: number;
  /** The bound it ran past, when that is what ended it. */
  cutOffMinutes?: number | undefined;
}
/** What the generations use of the operations registry. */
export interface OperationsPort {
  /** The open operations of an entrypoint. */
  running: (scope: string) => OperationView[];
  /**
   * Calls back for each
   * operation of `scope` that settles; the answer stops listening.
   */
  onSettled: (scope: string, callback: (operation: OperationView) => void) => () => void;
  /** Ends one that settled. */
  end?: (operation: { id: string }) => void;
  /** A generation was swapped out. */
  swapped?: (parts: { scope: string; generation: number; next: number }) => void;
}
/** What the generations know of an operation. */
export type OperationInfo = Pick<OperationView, "id" | "name" | "kind" | "origin" | "startedAt">;
/** The operations a generation holds. */
export interface OperationState {
  /** The generation's operations that have not settled. */
  operations?: OperationInfo[] | undefined;
  /** Whether the old module's `deactivate` waits for the last one. */
  isDeactivateDeferred?: boolean | undefined;
}

/** The line that says an operation finished. */
export function describeFinished(name: string) {
  return `Operation "${name}" finished; old module released`;
}

/** The line that says an operation was cut off. */
export function describeCutOff({ name, minutes }: { name: string; minutes: number | undefined }) {
  return `Cut off operation "${name}" after ${minutes} minutes; it ran past maxOperationMinutes`;
}

/**
 * The line about operations that still run after a swap.
 * @returns The line a swap adds when operations outlive their old module, else nothing
 */
export function describeStillRunning({ operations, now }: { operations: OperationInfo[]; now: number }) {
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

function openOf({ operations = [] }: OperationState) {
  return operations;
}

/**
 * Whether `deactivate` has to wait for open operations.
 * @param parts - `isForced`: the extension is shutting down, so nothing is kept alive
 * @returns Whether a stop must leave the old module's `deactivate` for later
 */
export function mustDefer({ state, isForced = false }: { state: OperationState; isForced?: boolean | undefined }) {
  return !isForced && openOf(state).length > 0;
}

/** What a settled (or cut off) operation leaves to do: close it, and release the old module after the last one. */
function settle({
  state,
  operation
}: {
  state: OperationState & { phase?: string | undefined };
  operation: OperationInfo;
}) {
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
 * Moves a generation by an event of one of its operations.
 * @returns A refusal-free step: an
 * event about an operation the generation does not hold changes nothing
 */
export function stepOperation<State extends { phase?: string | undefined }>({
  state,
  event
}: {
  state: State & OperationState;
  event: {
    type: string;
    operation?: OperationInfo;
    operationId?: string;
    minutes?: number;
  };
}) {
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
