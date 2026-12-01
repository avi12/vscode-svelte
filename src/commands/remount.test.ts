import assert from "node:assert/strict";
import { test } from "node:test";

import { remountModule } from "#shared/pages-vite.ts";

test("a module that mounts a page becomes its own hot boundary", () => {
  const result = remountModule({
    code: 'import { mount } from "svelte";\nmount(App);',
    id: "/page/main.ts"
  });
  const code = result?.code ?? "";

  assert.ok(code.includes("createMounts()"));
  assert.ok(code.includes("import.meta.hot.accept()"));
  assert.ok(code.includes("import.meta.hot.dispose(unmountAll)"));
});

test("other modules are left as written", () => {
  const result = remountModule({
    code: 'import { onMount } from "svelte";',
    id: "/page/other.ts"
  });

  assert.equal(result, undefined);
});
