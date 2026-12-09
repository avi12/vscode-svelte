// A frozen VS Code of commands, events and a service with events of its own, which counts what is registered
/** A VS Code disposable that counts its disposes. */
export class FakeDisposable {
  disposed = 0;
  readonly #onDispose: () => void;
  constructor(onDispose: () => void) {
    this.#onDispose = onDispose;
  }
  dispose() {
    this.disposed += 1;
    this.#onDispose();
  }
}

/** A VS Code of one command table, one event and a service with an event of its own; frozen like the real one. */
/** A new fake with nothing registered. */
export function createFake() {
  const commands = new Map<string, () => unknown>();
  const listeners = new Set<(value: number) => unknown>();
  const created: FakeDisposable[] = [];
  const tabGroups = Object.freeze({
    onDidChangeTabs(listener: () => unknown) {
      listeners.add(listener);
      return new FakeDisposable(() => listeners.delete(listener));
    }
  });
  const real = Object.freeze({
    version: "1.0.0",
    Disposable: FakeDisposable,
    commands: Object.freeze({
      registerCommand(id: string, callback: () => unknown) {
        commands.set(id, callback);
        const disposable = new FakeDisposable(() => commands.delete(id));
        created.push(disposable);
        return disposable;
      },
      getCommands: async () => [...commands.keys()]
    }),
    window: Object.freeze({
      tabGroups,
      onDidChangeActiveColorTheme(listener: (value: number) => unknown, thisArgs?: unknown, store?: unknown[]) {
        const bound = thisArgs === undefined ? listener : listener.bind(thisArgs);
        listeners.add(bound);
        const disposable = new FakeDisposable(() => listeners.delete(bound));
        store?.push(disposable);
        return disposable;
      },
      createStatusBarItem(failure?: Error) {
        const item = new FakeDisposable(() => {
          if (failure) {
            throw failure;
          }
        });
        created.push(item);
        return item;
      }
    })
  });
  return {
    real,
    created,
    commands,
    listeners,
    fire(value: number) {
      for (const listener of listeners) {
        listener(value);
      }
    }
  };
}
