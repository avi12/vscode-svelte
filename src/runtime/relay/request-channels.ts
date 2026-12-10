// What a `defineRequest` entrypoint's requests go through. A channel lasts as long as the loader, or the built
// extension, so the response of a request goes to the handler registered when it arrives, not when it was sent

import type { ExtensionContext } from "vscode";

import type { Entrypoint } from "#entrypoint/define.ts";
import type { RequestSend as requestsRequestSend } from "#entrypoint/requests.ts";
import type { Tag } from "#runtime/relay/generation-clock.ts";

import { attemptAsync, RelayFailure } from "./failure.ts";
import type { Failed, RelayResult } from "./failure.ts";

/** How long a response waits for a handler, which a swap registers within moments. */
const HANDLER_WAIT_MILLISECONDS = 120_000;
/** Prefixes the scope of a channel's requests, which are handed over, so none is ever taken over by another. */
const REQUEST_SCOPE_PREFIX = "request:";

type RequestSend = requestsRequestSend<unknown>;
type RequestEntrypoint = Extract<Entrypoint, { kind: "request" }>;

type Outcome = RelayResult<Response>;
type Receiver = (parts: { outcome: Outcome; tag: unknown }) => Promise<void>;
interface Channel {
  receiver: Receiver | undefined;
  waiting: Set<(receiver: Receiver) => void>;
  fetch: typeof fetch;
}

const channels: Map<string, Channel> = new Map();

/**
 * Keeps a handler running as the code that registers it. A web extension host has no `async_hooks`, so there it is
 * the handler itself; this module is part of its bundle, which can import no Node builtin.
 */
function boundToCaller(receiver: Receiver) {
  const hooks = globalThis.process?.getBuiltinModule?.("node:async_hooks");
  return hooks ? hooks.AsyncResource.bind(receiver) : receiver;
}

/** The handler registered now, else the next one; none when none comes. */
function receiverOf(channel: Channel) {
  if (channel.receiver) {
    return Promise.resolve(channel.receiver);
  }

  return new Promise((resolve: (receiver: Receiver | undefined) => void) => {
    const timer = setTimeout(() => {
      channel.waiting.delete(take);
      resolve(undefined);
    }, HANDLER_WAIT_MILLISECONDS);
    // A web worker's timer is a number
    timer.unref?.();

    function take(receiver: Receiver) {
      clearTimeout(timer);
      resolve(receiver);
    }
    channel.waiting.add(take);
  });
}

async function send({ channel, sent: { input, init, tag } }: { channel: Channel; sent: RequestSend }) {
  const outcome = await attemptAsync({
    run: () => channel.fetch(input, init),
    reason: RelayFailure.REQUEST_FAILED
  });
  const receiver = await receiverOf(channel);
  if (!receiver) {
    if (outcome.ok) {
      await outcome.value.body?.cancel();
    }

    return;
  }

  await receiver({
    outcome,
    tag
  });
}

/** Calls the definition's handlers; what fails goes to `onError`, or is logged. */
function receiverFor({ definition, context }: { definition: RequestEntrypoint; context: ExtensionContext }) {
  /** What the code that asked is told: what was thrown, not the typed wrapper. */
  async function report({ error, tag }: { error: Failed; tag: unknown }) {
    const { cause = error.message } = error;
    if (!definition.onError) {
      console.error(`The request ${definition.id} failed`, cause);
      return;
    }

    const { onError } = definition;
    const handled = await attemptAsync({
      run: () =>
        onError({
          error: cause,
          tag,
          context
        }),
      reason: RelayFailure.HANDLER_FAILED
    });
    if (!handled.ok) {
      console.error(`The request ${definition.id} failed`, handled.error.cause);
    }
  }

  async function receive({ outcome, tag }: Parameters<Receiver>[0]) {
    if (!outcome.ok) {
      await report({
        error: outcome.error,
        tag
      });
      return;
    }

    const handled = await attemptAsync({
      run: () =>
        definition.onResponse({
          response: outcome.value,
          tag,
          context
        }),
      reason: RelayFailure.HANDLER_FAILED
    });
    if (!handled.ok) {
      await report({
        error: handled.error,
        tag
      });
    }
  }
  return receive;
}

/** Registers the definition's handlers as the ones its channel hands responses to. */
export function openRequest({
  definition,
  context,
  fetchAs
}: {
  definition: RequestEntrypoint;
  context: ExtensionContext;
  /** The relay's, in `dev`. */
  fetchAs?: ((tag: Tag) => typeof fetch) | undefined;
}) {
  const known = channels.get(definition.id);

  const channel: Channel = known ?? {
    receiver: undefined,
    waiting: new Set(),
    fetch: globalThis.fetch
  };
  channels.set(definition.id, channel);
  channel.fetch =
    fetchAs?.({
      scope: `${REQUEST_SCOPE_PREFIX}${definition.id}`,
      generation: 0
    }) ?? ((...args) => globalThis.fetch(...args));
  // Bound, so a handler runs as the code of the generation that registers it, whoever sent the request
  const receiver = boundToCaller(
    receiverFor({
      definition,
      context
    })
  );
  channel.receiver = receiver;
  for (const take of channel.waiting) {
    take(receiver);
  }
  channel.waiting.clear();
  definition.connect({
    send: sent =>
      send({
        channel,
        sent
      })
  });
  return {
    dispose() {
      if (channel.receiver === receiver) {
        channel.receiver = undefined;
      }
    }
  };
}
