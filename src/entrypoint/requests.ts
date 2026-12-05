// The entrypoint that owns a kind of web request: whoever sends one, its response goes to the handler of the version
// that runs when it arrives, so a hot swap meanwhile loses nothing
import type { ExtensionContext } from "vscode";

import { EntrypointKind } from "./kinds.ts";

/** What a request is told apart by in `dev`, where its parts do not say it. A build's `fetch` ignores it. */
export interface RequestIdentity {
  /** Stands for the path, query, headers and body; the method, origin and credentials still count. */
  key?: string;
  /** Stands for the credentials, such as a user id for a token that rotates. */
  principal?: string;
}

declare global {
  interface RequestInit {
    identity?: RequestIdentity;
  }
}

/** What a response is handed over with. */
export interface RequestHandover<Tag> {
  response: Response;
  /** What `send` was given. */
  tag: Tag | undefined;
  context: ExtensionContext;
}

/** What a failed request, or a handler that threw, is handed over with. */
export interface RequestFailure<Tag> {
  error: unknown;
  tag: Tag | undefined;
  context: ExtensionContext;
}

/** The handlers of one kind of request. */
export interface RequestRegistration<Tag> {
  /** Names the requests across versions of the code. */
  id: string;
  onResponse(handover: RequestHandover<Tag>): unknown;
  onError?(failure: RequestFailure<Tag>): unknown;
}

/** One request to send: the arguments of `fetch`, and plain data for the handler. */
export interface RequestSend<Tag> {
  input: Parameters<typeof fetch>[0];
  init?: RequestInit;
  tag?: Tag;
}

/** What the running extension connects a definition to. */
export interface RequestChannel {
  send(request: RequestSend<unknown>): Promise<void>;
}

/** An entrypoint for requests whose responses go to its handlers; other modules import it and call `send`. */
export function defineRequest<Tag = unknown>(registration: RequestRegistration<Tag>) {
  const channel = Promise.withResolvers<RequestChannel>();
  return {
    ...registration,
    kind: EntrypointKind.REQUEST,
    connect(next: RequestChannel) {
      channel.resolve(next);
    },
    /** Resolves once a handler is done with the outcome. It never rejects for a failed request. */
    async send(request: RequestSend<Tag>) {
      const connected = await channel.promise;
      await connected.send(request);
    }
  } as const;
}
