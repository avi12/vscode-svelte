// The client build of Svelte, where `svelte/reactivity` really tracks: the test runs this with `--conditions=browser`
import { flushSync } from "svelte";
import { effect_root as effectRoot, render_effect as renderEffect } from "svelte/internal/client";

import { activeTextEditor, configuration, Member } from "#components/api/api.ts";

import { FakePort } from "./fake-port.ts";

const SETTLE_MS = 5;
const CONFIG_SIZE = 3;

function settle() {
  return new Promise(resolve => setTimeout(resolve, SETTLE_MS));
}

function isNumber(value: unknown): value is number {
  return typeof value === "number";
}

/** Mounts an effect that reads two stores, fires an event, unmounts; answers what it saw, as the test checks. */
export async function runClientScenario() {
  const port = new FakePort();
  port.answers.set(Member.ACTIVE_TEXT_EDITOR, { uri: "file:///a.ts" });
  port.answers.set(Member.GET_CONFIGURATION, { size: CONFIG_SIZE });

  const editor = activeTextEditor({ port });
  const config = configuration({
    port,
    section: "demo"
  });
  const seen: unknown[] = [];
  const idleListeners = port.liveListeners();

  const stop = effectRoot(() => {
    renderEffect(() => {
      seen.push(editor.current?.uri ?? null);
      seen.push(
        config.get({
          fallback: 0,
          isValid: isNumber,
          key: "size"
        })
      );
    });
  });
  flushSync();
  await settle();
  flushSync();
  const afterLoad = [...seen];
  const listenersWhileMounted = port.liveListeners();

  port.answers.set(Member.ACTIVE_TEXT_EDITOR, { uri: "file:///b.ts" });
  port.emit({ event: Member.ACTIVE_TEXT_EDITOR_CHANGED });
  await settle();
  flushSync();
  const afterEvent = [...seen];

  stop();
  flushSync();
  await settle();
  await settle();
  return {
    afterEvent,
    afterLoad,
    idleListeners,
    listenersAfterStop: port.liveListeners(),
    listenersWhileMounted
  };
}
