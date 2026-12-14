import assert from "node:assert/strict";
import { test } from "node:test";

import { devConfigSchema, pagesOrigin } from "./config.ts";

test("every key is optional, and the webviews default to Vite's port", () => {
  assert.equal(pagesOrigin(devConfigSchema.parse({})), "http://localhost:5173");
});

test("webviews are served from the configured port", () => {
  assert.equal(
    pagesOrigin(
      devConfigSchema.parse({
        dev: {
          server: {
            port: 5000
          }
        }
      })
    ),
    "http://localhost:5000"
  );
});

test("an unknown key, such as the former host entry, is rejected", () => {
  assert.equal(
    devConfigSchema.safeParse({
      host: {
        entry: "lib/extension.ts"
      }
    }).success,
    false
  );
});
