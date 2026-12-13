import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { withDocReferences } from "./css-data.generated.ts";

describe("withDocReferences", () => {
  it("links a standard property and its values, and leaves a symbol without a page bare", () => {
    const data = withDocReferences({
      data: {
        properties: [
          {
            name: "cursor",
            values: [{ name: "move" }]
          },
          { name: "-winui-nothing" }
        ]
      }
    });
    const [cursor, own] = data.properties;
    assert.equal(cursor?.references?.[0]?.name, "MDN: cursor");
    assert.equal(cursor?.values?.[0]?.references?.[0]?.name, "MDN: cursor");
    assert.equal(own?.references, undefined);
  });

  it("adds the plugin's own page after the web's", () => {
    const data = withDocReferences({
      data: {
        properties: [{ name: "-winui-based-on" }]
      },
      links: ({ name }) => [
        {
          url: `https://example.com/${name}`,
          label: "Own"
        }
      ]
    });
    assert.deepEqual(data.properties[0]?.references, [
      {
        name: "Own",
        url: "https://example.com/-winui-based-on"
      }
    ]);
  });
});
