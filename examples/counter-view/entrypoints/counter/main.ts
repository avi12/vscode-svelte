import { mount } from "svelte";
import { linkToHost } from "vscode-svelte/page";

import { isHostMessage } from "@/utils/protocol.ts";
import type { HostMessage, PageMessage } from "@/utils/protocol.ts";

import App from "./App.svelte";

const target = document.getElementById("app");
if (target === null) {
  throw new Error("The page shell has no #app element");
}

mount(App, {
  target,
  props: {
    host: linkToHost<PageMessage, HostMessage>(isHostMessage)
  }
});
