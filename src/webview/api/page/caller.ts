import type { HandleDto } from "#webview/api/dto.ts";
import { API_OP, API_TARGET_KIND } from "#webview/api/protocol.ts";
import type { PageDisposable } from "#webview/api/types.ts";

// The page's untyped calls into the generic api: the typed client and the parity layers are both made of these
import { invokeApi, listenApi, releaseApi } from "./client.ts";
import type { ApiScope } from "./scope.ts";
import { encode, rememberHandle, revive } from "./wire.ts";

/** What a page calls a member of the VS Code API with, by path (`window.showInformationMessage`). */
export interface MemberCaller {
  /** Calls a function member. */
  call(path: string, ...args: unknown[]): Promise<unknown>;
  /** Reads a value member. */
  get(path: string): Promise<unknown>;
  /** Listens to an event member until the returned handle is disposed, or the scope ends. */
  listen(path: string, listener: (event: unknown) => void): PageDisposable;
}

/** What a page calls a handle's object with. */
type Operation = (typeof API_OP)[keyof typeof API_OP];

interface HandleCaller {
  call(member: string, ...args: unknown[]): Promise<unknown>;
  get(member: string): Promise<unknown>;
  set(member: string, value: unknown): Promise<void>;
  dispose(): void;
  [Symbol.dispose](): void;
}

function disposable(dispose: () => void) {
  const result: PageDisposable = {
    dispose,
    [Symbol.dispose]: dispose
  };
  return result;
}

/** The calls of one scope. */
export function createCaller(scope: ApiScope) {
  function makeHandle(dto: HandleDto) {
    const { handle, type } = dto;

    function onHandle({ op, member, args }: { op: Operation; member: string; args: unknown[] }) {
      return invokeApi({
        scope: scope.id,
        target: {
          kind: API_TARGET_KIND.HANDLE,
          op,
          handle,
          member,
          args: args.map(encode)
        }
      }).then(answer =>
        revive({
          value: answer,
          makeHandle
        })
      );
    }

    function dispose() {
      releaseApi({
        scope: scope.id,
        handle
      });
    }

    const object: HandleCaller & {
      handle: string;
      type: string;
    } = {
      handle,
      type,
      call: (member, ...args) =>
        onHandle({
          op: API_OP.CALL,
          member,
          args
        }),
      get: member =>
        onHandle({
          op: API_OP.GET,
          member,
          args: []
        }),
      async set(member, value) {
        await onHandle({
          op: API_OP.SET,
          member,
          args: [value]
        });
      },
      dispose,
      [Symbol.dispose]: dispose
    };
    rememberHandle({
      object,
      dto
    });
    return object;
  }

  function onMember({ op, path, args }: { op: Operation; path: string; args: unknown[] }) {
    return invokeApi({
      scope: scope.id,
      target: {
        kind: API_TARGET_KIND.MEMBER,
        op,
        path,
        args: args.map(encode)
      }
    }).then(answer =>
      revive({
        value: answer,
        makeHandle
      })
    );
  }

  const caller: MemberCaller = {
    call: (path, ...args) =>
      onMember({
        op: API_OP.CALL,
        path,
        args
      }),
    get: path =>
      onMember({
        op: API_OP.GET,
        path,
        args: []
      }),
    listen(path, listener) {
      const { dispose } = listenApi({
        scope: scope.id,
        path,
        receive: value =>
          listener(
            revive({
              value,
              makeHandle
            })
          ),
        started: () => undefined,
        refused: error => console.error(`The VS Code event ${path} cannot be heard`, error)
      });
      return disposable(dispose);
    }
  };
  return caller;
}
