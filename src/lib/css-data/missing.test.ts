import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import * as z from "zod";

const dataSchema = z.object({
  version: z.literal(1.1),
  properties: z.array(
    z.object({
      name: z.string(),
      references: z.array(
        z.object({
          name: z.string(),
          url: z.string().startsWith("https://developer.mozilla.org/")
        })
      ),
      values: z.array(
        z.object({
          name: z.string(),
          description: z.string().min(8),
          references: z
            .array(
              z.object({
                name: z.string(),
                url: z.string()
              })
            )
            .min(1)
        })
      )
    })
  )
});

test("the custom data of the properties VS Code lacks has a link and a sentence for each name", () => {
  const data = dataSchema.parse(JSON.parse(readFileSync(new URL("missing.generated.json", import.meta.url), "utf8")));
  assert.ok(data.properties.length >= 4);
  for (const property of data.properties) {
    for (const value of property.values) {
      assert.doesNotMatch(
        value.description,
        /Scales the image|^A (keyword )?value of \S+\.?$/u,
        `${property.name}: ${value.name}`
      );
    }
  }
});
