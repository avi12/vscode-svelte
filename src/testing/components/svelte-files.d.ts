// `tsc` reads no Svelte file, so the components the tests mount have no type there; `svelte-check` types the components
declare module "*.svelte";
