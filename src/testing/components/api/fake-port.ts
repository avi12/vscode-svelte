// A port for tests: answers from a table, and lets a test fire events and count live listeners
import type { ApiPort, PortCall, PortSubscription } from "#components/api/api.ts";

/** Records what a store asks of the port and answers from `answers`. */
export class FakePort implements ApiPort {
  readonly answers = new Map<string, unknown>();
  readonly calls: PortCall[] = [];
  readonly listeners = new Map<string, Set<(payload: unknown) => void>>();

  call(request: PortCall) {
    this.calls.push(request);
    return Promise.resolve(this.answers.get(request.member));
  }

  subscribe({ event, listener }: PortSubscription) {
    const set = this.listeners.get(event) ?? new Set();
    set.add(listener);
    this.listeners.set(event, set);
    return () => {
      set.delete(listener);
    };
  }

  emit({ event, payload }: { event: string; payload?: unknown }) {
    for (const listener of this.listeners.get(event) ?? []) {
      listener(payload);
    }
  }

  liveListeners() {
    return [...this.listeners.values()].reduce((sum, set) => sum + set.size, 0);
  }
}
