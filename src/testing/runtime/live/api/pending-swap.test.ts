// What code is waiting for when it is swapped out, a pick, an input, a button or a test run, goes to the new code
import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";

import { createLiveApi } from "#runtime/live-api.cjs";
import { createFakeVscode } from "#testing/runtime/fake-vscode.ts";

const SCOPE = "background";
const COMMAND = "sample.ask";

type Any = ReturnType<typeof JSON.parse>;

class TokenSource {
  #listeners: (() => void)[] = [];
  token = {
    isCancellationRequested: false,
    onCancellationRequested: (listener: () => void) => this.#listeners.push(listener)
  };

  cancel() {
    this.token.isCancellationRequested = true;
    for (const listener of this.#listeners.splice(0)) {
      listener();
    }
  }
}

class TestRunRequest {
  include: unknown;
  exclude: unknown;
  profile: unknown;

  constructor(include: unknown, exclude: unknown, profile: unknown) {
    Object.assign(this, {
      include,
      exclude,
      profile
    });
  }
}

/** A question the user has not answered yet. */
interface Asked {
  name: string;
  args: Any[];
  answer(value: unknown): void;
}

function setUp() {
  const fake = createFakeVscode();
  const asked: Asked[] = [];
  const module: Any = {
    ...fake.module,
    window: Object.create(fake.module.window)
  };
  function asking(name: string) {
    return (...args: Any[]) =>
      new Promise(answer => {
        asked.push({
          name,
          args,
          answer
        });
        const token = args.find((argument: Any) => argument?.onCancellationRequested);
        token?.onCancellationRequested(() => answer(undefined));
      });
  }
  for (const name of ["showQuickPick", "showInputBox", "showInformationMessage"]) {
    Object.defineProperty(module.window, name, {
      value: asking(name),
      configurable: true,
      enumerable: true
    });
  }
  const profiles: Any[] = [];
  const runs: { ended: number }[] = [];
  module.tests = {
    createTestController: (id: string) => ({
      id,
      dispose() {},
      createRunProfile(...[label, , handler]: Any[]) {
        const profile = {
          label,
          handler,
          dispose() {}
        };
        profiles.push(profile);
        return profile;
      },
      createTestRun() {
        const run = {
          ended: 0,
          end: () => run.ended++
        };
        runs.push(run);
        return run;
      }
    })
  };
  Object.assign(module, {
    CancellationTokenSource: TokenSource,
    TestRunRequest
  });
  const live = createLiveApi({
    vscode: module,
    swapMessage: "liveSwap"
  });
  const api: Any = live.api;
  function run<T>(task: () => T) {
    return live.runInScope({
      scope: SCOPE,
      task
    });
  }
  async function swap(register: () => void) {
    assert.deepEqual(live.disposeGeneration(SCOPE), []);
    await nextTurn();
    run(register);
    assert.deepEqual(await live.adoptViews(), []);
    await nextTurn();
  }
  return {
    fake,
    api,
    asked,
    profiles,
    runs,
    run,
    swap
  };
}

/** A command that picks, asks for a name, then confirms, writing down which version finished. */
function asksThrice({ api, version, finished }: { api: Any; version: number; finished: string[] }) {
  return () => {
    api.commands.registerCommand(COMMAND, async () => {
      const picked = await api.window.showQuickPick(
        [
          {
            label: "one",
            version
          }
        ],
        { title: "Pick" }
      );
      const named = await api.window.showInputBox({ prompt: "Name" });
      const confirmed = await api.window.showInformationMessage("Go?", "Yes");
      finished.push(`${version}: ${picked?.version} ${named} ${confirmed}`);
      return version;
    });
  };
}

test("a pending pick or input is asked anew by the new code, with the earlier answers and what was typed", async () => {
  const { api, asked, run, swap, fake } = setUp();
  const finished: string[] = [];
  run(
    asksThrice({
      api,
      version: 1,
      finished
    })
  );
  const result = fake.module.commands.executeCommand(COMMAND);
  await swap(
    asksThrice({
      api,
      version: 2,
      finished
    })
  );
  assert.deepEqual(
    asked.map(each => each.name),
    ["showQuickPick", "showQuickPick"]
  );
  asked[1]?.answer(asked[1].args[0][0]);
  await nextTurn();
  asked[2]?.args[0].validateInput("typ");
  await swap(
    asksThrice({
      api,
      version: 3,
      finished
    })
  );
  // The pick is not asked again, and the box holds what was typed
  assert.deepEqual(
    asked.slice(3).map(each => [each.name, each.args[0].value]),
    [["showInputBox", "typ"]]
  );
  asked[3]?.answer("typed");
  await nextTurn();
  asked[4]?.answer("Yes");
  assert.equal(await result, 3);
  assert.deepEqual(finished, ["3: 3 typed Yes"]);
});

test("a message left open runs the new command once its button is pressed", async () => {
  const { api, asked, run, swap, fake } = setUp();
  const finished: string[] = [];
  function register(version: number) {
    return () => {
      api.commands.registerCommand(COMMAND, async () => {
        const confirmed = await api.window.showInformationMessage("Go?", "Yes");
        finished.push(`${version} ${confirmed}`);
      });
    };
  }
  run(register(1));
  const result = fake.module.commands.executeCommand(COMMAND);
  await swap(register(2));
  assert.equal(asked.length, 1);
  asked[0]?.answer("Yes");
  await result;
  assert.deepEqual(finished, ["2 Yes"]);
});

test("a message the new activate shows again keeps the one on screen", async () => {
  const { api, asked, run, swap } = setUp();
  const finished: string[] = [];
  function activate(version: number) {
    return () => {
      api.window.showInformationMessage("Welcome", "Open").then(() => finished.push(`${version}`));
    };
  }
  run(activate(1));
  await swap(activate(2));
  assert.equal(asked.length, 1);
  asked[0]?.answer("Open");
  await nextTurn();
  assert.deepEqual(finished, ["2"]);
});

test("a running test run is ended and the same request goes to the new handler", async () => {
  const { api, profiles, runs, run, swap } = setUp();
  const handled: string[] = [];
  function register(version: number) {
    return () => {
      const controller = api.tests.createTestController("sample", "Sample");
      controller.createRunProfile("Run", 1, async (request: Any, token: Any) => {
        const testRun = controller.createTestRun(request);
        handled.push(`${version} ${request.include}`);

        if (version === 1) {
          await new Promise<void>(resolve => token.onCancellationRequested(resolve));
        }

        testRun.end();
      });
    };
  }
  run(register(1));
  const result = profiles[0].handler(
    {
      include: "all",
      exclude: undefined
    },
    new TokenSource().token
  );
  await swap(register(2));
  await result;
  assert.deepEqual(handled, ["1 all", "2 all"]);
  assert.ok(runs[0] && runs[0].ended > 0);
});

test("a held tree view reaches the one made anew, and an expanded thread is not made anew", async () => {
  const fake = createFakeVscode();
  const views: Any[] = [];
  const threads: Any[] = [];
  const live = createLiveApi({
    vscode: Object.assign(
      { ...fake.module },
      {
        window: Object.create(fake.module.window, {
          createTreeView: {
            value() {
              const view = {
                number: views.length,
                dispose() {}
              };
              views.push(view);
              return view;
            }
          }
        }),
        comments: {
          createCommentController: () => ({
            options: undefined,
            dispose() {},
            createCommentThread() {
              const thread = {
                collapsibleState: 1,
                dispose() {}
              };
              threads.push(thread);
              return thread;
            }
          })
        }
      }
    ),
    swapMessage: "liveSwap"
  });
  const held: Any = live.api;
  async function generation(placeHolder: string) {
    assert.deepEqual(live.disposeGeneration(SCOPE), []);
    await nextTurn();
    return live.runInScope({
      scope: SCOPE,
      task() {
        const controller = held.comments.createCommentController("sample", "Sample");
        controller.options = { placeHolder };
        controller.createCommentThread("uri", "range", []);
        return held.window.createTreeView("sample.tree", {
          treeDataProvider: {
            getChildren: () => []
          }
        });
      }
    });
  }
  const view = await generation("first");
  assert.equal(view.number, 0);
  await generation("second");
  assert.equal(threads.length, 1);
  threads[0].collapsibleState = 0;
  await generation("third");
  assert.equal(threads.length, 2);
  live.forgetViews(["sample.tree"]);
  await generation("third");
  assert.equal(view.number, 1);
});
