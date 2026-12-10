// What the generation's machine is told and what it asks for: its events and effects, as plain data

import type { ReasonKind } from "#runtime/host/state/result.ts";
import type { Phase } from "#runtime/host/state/states.ts";

import { OperationEffect, OperationEvent } from "./operation-step.ts";
import type { OperationInfo, OperationState } from "./operation-step.ts";

/** What happened to a generation. */
export const GenerationEvent = Object.freeze({
  START: "start",
  ACTIVATED: "activated",
  ACTIVATE_FAILED: "activate-failed",
  STOP: "stop",
  TORN_DOWN: "torn-down",
  ...OperationEvent
});

/** What the shell is asked to do; each is plain data, run in the order listed. */
export const Effect = Object.freeze({
  DEACTIVATE: "deactivate",
  DISPOSE_SUBSCRIPTIONS: "dispose-subscriptions",
  DISPOSE_REGISTRATIONS: "dispose-registrations",
  RELEASE_HANDLES: "release-handles",
  LOG: "log",
  RETIRE_CLOCK: "retire-clock",
  PUBLISH: "publish",
  REPORT_MANIFEST: "report-manifest",
  REFUSE: "refuse",
  BEGIN_SWAP: "begin-swap",
  STOP_ENTRY: "stop-entry",
  ACTIVATE_NEXT: "activate-next",
  ACTIVATE_PREVIOUS: "activate-previous",
  OPERATION_OPEN: OperationEffect.OPERATION_OPEN,
  OPERATION_CLOSE: OperationEffect.OPERATION_CLOSE,
  DEFER_DEACTIVATE: OperationEffect.DEFER_DEACTIVATE
});

/** Which clock generation an effect means: the one the caller asked for, or a fresh one. */
export const ClockGeneration = Object.freeze({
  REQUESTED: "requested",
  FRESH: "fresh"
});

/** One of `Effect`. */
export type EffectType = (typeof Effect)[keyof typeof Effect];
/** An effect to run, as data. */
export interface EffectData {
  /** What to do. */
  type: EffectType;
  /** The entrypoint it is about. */
  name?: string;
  /** A generation, or which clock generation (`ClockGeneration`). */
  generation?: number | string;
  /** What to log. */
  message?: string;
  /** What to log if it throws. */
  onError?: string;
  /** For a refusal: its `Reason`. */
  reason?: ReasonKind;
  /** For a refusal: the phase it was in. */
  from?: string | undefined;
  /** For a refusal: what it was asked to move to. */
  to?: string | undefined;
  /** For an operation effect: which one. */
  operation?: OperationInfo;
  /** For `RELEASE_HANDLES`: leave the handles an operation owns. */
  isKeepingOperations?: boolean;
}
/** Where a generation is, as far as its machine knows. */
export type GenerationState = {
  name: string;
  generation: number;
  phase: Phase | undefined;
} & OperationState;
/** An event of a generation, as data. */
export interface GenerationEventData {
  /** One of `GenerationEvent`. */
  type: string;
  /** What to log. */
  message?: string;
  /** A stop that keeps nothing alive: the extension is shutting down. */
  isForced?: boolean;
  /** For `OPERATION_OPEN`. */
  operation?: OperationInfo;
  /** For `OPERATION_SETTLED` and `OPERATION_EXPIRED`. */
  operationId?: string;
  /** For `OPERATION_EXPIRED`: the bound it ran past. */
  minutes?: number;
}
