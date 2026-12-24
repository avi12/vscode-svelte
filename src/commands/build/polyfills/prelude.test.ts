import assert from "node:assert/strict";
import { test } from "node:test";

import type { Rolldown } from "vite";

import { fakeOf } from "#testing/runtime/fake-of.ts";

import { prepend } from "./prelude.ts";

/** The code of a chunk with `text` put ahead of it. */
function prepended({ code, text }: { code: string; text: string }) {
  const chunk = fakeOf<Rolldown.OutputChunk>({ code });
  prepend({
    bundle: {},
    chunk,
    text
  });
  return chunk.code;
}

test("the line that names the interpreter stays first, and strict mode stays on", () => {
  assert.equal(
    prepended({
      code: '#!/usr/bin/env node\n"use strict";run();\n',
      text: "add();"
    }),
    '#!/usr/bin/env node\n"use strict";add();\n"use strict";run();\n'
  );
  assert.equal(
    prepended({
      code: "'use strict'\nrun();\n",
      text: "add();"
    }),
    "'use strict';add();\n'use strict'\nrun();\n"
  );
  assert.equal(
    prepended({
      code: '/*! ACME */\n// By hand\n"use strict";run();\n',
      text: "add();"
    }),
    '"use strict";add();\n/*! ACME */\n// By hand\n"use strict";run();\n'
  );
  assert.equal(
    prepended({
      code: '/* "use strict" */run();\n',
      text: "add();"
    }),
    'add();\n/* "use strict" */run();\n'
  );
  assert.equal(
    prepended({
      code: "run();\n",
      text: "add();"
    }),
    "add();\nrun();\n"
  );
});
