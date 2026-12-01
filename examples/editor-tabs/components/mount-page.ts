import { mount } from "svelte";
import type { Component } from "svelte";
import { linkToHost } from "vscode-svelte/page";
import type { HostLink } from "vscode-svelte/page";

import { isHostMessage } from "@/utils/protocol.ts";
import type { HostMessage, PageMessage } from "@/utils/protocol.ts";

/** Every page's link to the extension host. */
export type PaletteLink = HostLink<PageMessage, HostMessage>;

/** Mounts a page's root component in the shell's `#app`, linked to the host. */
export function mountPage(root: Component<{ host: PaletteLink }>) {
  const target = document.getElementById("app");
  if (target === null) {
    throw new Error("The page shell has no #app element");
  }

  mount(root, {
    target,
    props: {
      host: linkToHost<PageMessage, HostMessage>(isHostMessage)
    }
  });
}
