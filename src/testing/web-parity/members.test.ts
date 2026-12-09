// Every member the parity layer calls has an answer in the host: a table member of the generic api, or one of the
// scoped window bridge's own
import assert from "node:assert/strict";
import { test } from "node:test";

import { ParityMember } from "#web/parity/port.ts";
import { MEMBERS } from "#webview/api/members.ts";
import { WINDOW_EVENT, WINDOW_METHOD } from "#webview/window/schema/names.ts";

test("each parity member is served by the generic api or the scoped window bridge", () => {
  const scoped = new Set<string>([...Object.values(WINDOW_METHOD), ...Object.values(WINDOW_EVENT)]);
  for (const member of Object.values(ParityMember)) {
    assert.ok(MEMBERS.has(member) || scoped.has(member), `${member} has no host answer`);
  }
});
