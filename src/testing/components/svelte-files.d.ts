// `tsc` reads no Svelte file: the tests that mount components see each as a component of any props, while
// `svelte-check` types the components themselves
declare module "*.svelte" {
  import type { Component } from "svelte";

  const component: Component;
  export default component;
}
