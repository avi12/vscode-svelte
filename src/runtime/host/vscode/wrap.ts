import { Kind } from "#shared/api/api.ts";

import { isFunction, isName, isObject } from "./guards.ts";
import type { HandleRegistry } from "./handles.ts";
import { isCallable, memberOf } from "./members.ts";
import { isDisposable } from "./tracker.ts";
import type { Tracker } from "./tracker.ts";
import { forwardingTraps } from "./traps.ts";

/** The names of events: `onDidChangeTabs`, `onWillSaveTextDocument` */
const EVENT_NAME = /^on[A-Z]/u;

/** What the wrappers of one generation record into. */
export interface Recording {
  readonly tracker: Tracker;
  readonly handles: HandleRegistry;
}

interface Wrapping<T extends object> {
  readonly real: T;
  /** The namespace of the generated tables the object is, or none for an object one of them returned */
  readonly namespace?: string;
  readonly recording: Recording;
}

interface Caller {
  readonly fn: (...args: unknown[]) => unknown;
  readonly owner: object;
  readonly isEvent: boolean;
  readonly hasHandle: boolean;
  readonly recording: Recording;
}

/** A stand-in for `real` whose reads and calls are recorded; the real object is the `this` of every call. */
export function wrapObject<T extends object>({ real, namespace, recording }: Wrapping<T>) {
  if (!isObject(real)) {
    throw new TypeError("Only an object can be tracked");
  }

  const wrappers = new WeakMap<object, unknown>();
  // An empty target: VS Code freezes its namespaces, and a proxy over a frozen object may only answer its values
  const target: T = Object.create(null);

  function wrapFunction({ key, fn }: { key: string; fn: (...args: unknown[]) => unknown }) {
    const known = wrappers.get(fn);
    if (known !== undefined) {
      return known;
    }

    const member =
      namespace === undefined
        ? undefined
        : memberOf({
            namespace,
            name: key
          });
    const isEvent = member === undefined ? EVENT_NAME.test(key) : member.kind === Kind.EVENT;
    const isPlain = member !== undefined && !isCallable(member);
    const wrapper = isPlain
      ? fn
      : callerOf({
          fn,
          owner: real,
          isEvent,
          hasHandle: member?.handle === true,
          recording
        });
    wrappers.set(fn, wrapper);
    return wrapper;
  }

  function answer(key: string | symbol) {
    const value: unknown = Reflect.get(real, key);
    if (!isName(key)) {
      return value;
    }

    if (isFunction(value)) {
      return wrapFunction({
        key,
        fn: value
      });
    }

    return isEventSource(value)
      ? wrapObject({
          real: value,
          recording
        })
      : value;
  }

  return new Proxy<T>(
    target,
    forwardingTraps({
      real,
      read: answer
    })
  );
}

function callerOf({ fn, owner, isEvent, hasHandle, recording }: Caller) {
  const { tracker, handles } = recording;

  function call(args: unknown[]) {
    const result = fn.apply(owner, args);
    tracker.track(result);

    const isHandled = hasHandle && isObject(result);
    if (isHandled) {
      handles.handleFor(result);
    }

    return result;
  }

  if (!isEvent) {
    return (...args: unknown[]) => call(args);
  }

  // The listener falls silent with its generation, so a subscription VS Code still holds never fires old code
  return (listener: unknown, thisArgs?: unknown, disposables?: unknown) => {
    if (!isFunction(listener)) {
      return call([listener, thisArgs, disposables]);
    }

    const callback = listener;
    function guarded(...args: unknown[]) {
      return tracker.isActive() ? callback.apply(thisArgs, args) : undefined;
    }

    const subscription = call([guarded]);
    const isStored = Array.isArray(disposables) && isDisposable(subscription);
    if (isStored) {
      disposables.push(subscription);
    }

    return subscription;
  };
}

/** Whether `value` carries events of its own, such as `window.tabGroups`, whose subscriptions must be tracked too. */
function isEventSource(value: unknown): value is object {
  const isPlainObject = isObject(value) && !Array.isArray(value);
  if (!isPlainObject) {
    return false;
  }

  let object: object | null = value;
  while (object !== null && object !== Object.prototype) {
    const hasEvent = Object.getOwnPropertyNames(object).some(key => EVENT_NAME.test(key));
    if (hasEvent) {
      return true;
    }

    object = Object.getPrototypeOf(object);
  }

  return false;
}
