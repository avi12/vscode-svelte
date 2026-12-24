import { Float16Array as StandIn } from "@petamoriken/float16";

/**
 * `Float16Array` (ES2025): the engine's own, or a stand-in that a host bundle takes by import. No code of its own can
 * make a real typed array, so `ArrayBuffer.isView` says no to it and native modules do not take it. That is why it
 * never becomes a global: other extensions of the same host look for one to decide what they can do.
 */
const float16Array = globalThis.Float16Array ?? StandIn;

export { float16Array as Float16Array };
