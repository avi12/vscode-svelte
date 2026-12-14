// The rune stores: shapes against the generated tables, server render, and the client's subscribe and release
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import * as z from "zod";

import {
  activeTextEditor,
  authSession,
  configuration,
  diagnostics,
  fromEvent,
  Member,
  setApiPort,
  toApiPort
} from "#components/api/api.ts";
import { allApiTables, Kind } from "#shared/api/api.ts";

import { FakePort } from "./fake-port.ts";

const resultSchema = z.object({
  afterEvent: z.array(z.unknown()),
  afterLoad: z.array(z.unknown()),
  idleListeners: z.number(),
  listenersAfterStop: z.number(),
  listenersWhileMounted: z.number()
});
const SCENARIO = pathToFileURL(fileURLToPath(new URL("reactive-client.ts", import.meta.url))).href;
const LISTENERS_PER_MOUNT = 2;
const LOADED_TAIL = 2;
const CONFIG_SIZE = 3;

function isNumber(value: unknown): value is number {
  return typeof value === "number";
}

test("every member a store reads is in the generated tables, with the right kind", () => {
  const kinds = new Map(
    allApiTables().flatMap(table => table.members.map(member => [`${table.namespace}.${member.name}`, member.kind]))
  );
  for (const member of Object.values(Member)) {
    const kind = kinds.get(member);
    assert.ok(kind, `${member} is missing`);
    assert.equal(kind === Kind.EVENT, member.includes(".onDid"), member);
  }
});

test("without a port, a store holds its initial value on the server", () => {
  setApiPort(undefined);
  assert.equal(activeTextEditor().current, null);
  assert.equal(activeTextEditor().loaded, false);
  assert.deepEqual(diagnostics({ uri: "file:///a.ts" }).current, []);
  assert.equal(
    authSession({
      providerId: "github",
      scopes: ["repo"]
    }).current,
    null
  );
});

test("fromEvent keeps an invalid answer out of current", () => {
  const store = fromEvent({
    event: "e",
    initial: 1,
    isValid: isNumber,
    port: new FakePort(),
    read: () => "no"
  });
  assert.equal(store.current, 1);
});

test("configuration.get falls back for an unset key", () => {
  const config = configuration({
    port: new FakePort(),
    section: "demo"
  });
  assert.equal(
    config.get({
      fallback: 7,
      isValid: isNumber,
      key: "size"
    }),
    7
  );
});

test("in the client, readers subscribe, follow an event, and release on stop", () => {
  const script = `import(${JSON.stringify(SCENARIO)}).then((m) => m.runClientScenario()).then((r) => console.log(JSON.stringify(r)))`;
  const run = spawnSync(process.execPath, ["--conditions=browser", "--input-type=module", "-e", script], {
    encoding: "utf8"
  });
  assert.equal(run.status, 0, run.stderr);
  const out = resultSchema.parse(JSON.parse(run.stdout.trim().split("\n").at(-1) ?? "{}"));
  assert.equal(out.idleListeners, 0);
  assert.deepEqual(out.afterLoad.slice(-LOADED_TAIL), ["file:///a.ts", CONFIG_SIZE]);
  assert.equal(out.listenersWhileMounted, LISTENERS_PER_MOUNT);
  assert.equal(out.afterEvent.at(-LOADED_TAIL), "file:///b.ts");
  assert.equal(out.listenersAfterStop, 0);
});

test("toApiPort hands the stores' requests to a path port", async () => {
  const seen: unknown[] = [];
  const port = toApiPort({
    call: async (member, args) => seen.push([member, args]),
    subscribe(member, listener) {
      seen.push([member, typeof listener]);
      return () => seen.push("stopped");
    }
  });
  await port.call({ member: "window.activeTextEditor" });
  port.subscribe({
    event: "window.onDidChangeActiveTextEditor",
    listener: () => undefined
  })();
  assert.deepEqual(seen, [
    ["window.activeTextEditor", undefined],
    ["window.onDidChangeActiveTextEditor", "function"],
    "stopped"
  ]);
});
