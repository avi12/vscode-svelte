import { mount } from "svelte";

import App from "./App.svelte";

const target = document.getElementById("app");
if (target === null) {
  throw new Error("The page shell has no #app element");
}

mount(App, { target });
