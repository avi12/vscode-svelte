import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { importInsert } from "#runtime/entrypoints/surround-import.ts";

const spec = {
  name: "Card",
  from: "lib/components"
};

describe("importInsert", () => {
  it("adds a script when the file has none", () => {
    assert.deepEqual(
      importInsert({
        text: "<p>a</p>",
        spec
      }),
      {
        offset: 0,
        text: '<script>\n  import { Card } from "lib/components";\n</script>\n\n'
      }
    );
  });

  it("adds after the opening of the instance script, skipping the module one", () => {
    const text = '<script module>\nexport const a = 1;\n</script>\n<script lang="ts">\n  let b = 2;\n</script>';
    const insert = importInsert({
      text,
      spec
    });
    assert.equal(insert?.offset, text.indexOf('lang="ts">') + 'lang="ts">'.length);
    assert.equal(insert?.text, '\n  import { Card } from "lib/components";');
  });

  it("writes a default import", () => {
    const insert = importInsert({
      text: "<script></script>",
      spec: {
        ...spec,
        isDefault: true
      }
    });
    assert.equal(insert?.text, '\n  import Card from "lib/components";');
  });

  it("adds nothing when the name is already imported", () => {
    const text = '<script>\n  import { Button, Card } from "x";\n</script>';
    assert.equal(
      importInsert({
        text,
        spec
      }),
      undefined
    );
  });

  it("uses the line ending it is given", () => {
    assert.equal(
      importInsert({
        text: "",
        spec,
        eol: "\r\n"
      })?.text.includes("\r\n"),
      true
    );
  });
});
