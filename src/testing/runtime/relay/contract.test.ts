// The relay's wire: the committed schema, the module generated from it and the fixtures Rust and TypeScript share
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { describe, it } from "node:test";

import * as z from "zod/mini";

import { createAnswerSchema, OnAbort, RelayCommand, RelayEvent } from "#runtime/relay/protocol.cjs";
import { ProxyRoute } from "#runtime/relay/route.cjs";
import { generateWireModule } from "#testing/runtime/relay/wire-module.ts";

const CONTRACT = new URL("../../../../tooling/contract/relay/", import.meta.url);
const GENERATED = new URL("../../../runtime/relay/wire.generated.cjs", import.meta.url);
const UPDATE_VARIABLE = "UPDATE_CONTRACT";

function lines(file: string) {
  return readFileSync(new URL(file, CONTRACT), "utf8").split("\n").filter(Boolean);
}

const lineSchema = z.record(z.string(), z.unknown());
const requestSchema = z.object({ request: z.object({ route: z.optional(z.unknown()) }) });
const abortSchema = z.object({ abort: z.object({ upstream: z.string() }) });

/** The tag of a wire line: its only key. */
function tagOf(line: string) {
  return Object.keys(lineSchema.parse(JSON.parse(line)))[0];
}

/** The kind of a route: its value, or the key of its object. */
function kindOf(route: unknown) {
  return typeof route === "string" ? route : Object.keys(z.record(z.string(), z.unknown()).parse(route))[0];
}

describe("relay contract", () => {
  it("generates the committed module from the committed schema", () => {
    const schema: unknown = JSON.parse(readFileSync(new URL("relay.schema.json", CONTRACT), "utf8"));
    const text = generateWireModule(schema);
    if (process.env[UPDATE_VARIABLE]) {
      writeFileSync(GENERATED, text);
    }

    assert.equal(readFileSync(GENERATED, "utf8"), text, `run the tests with ${UPDATE_VARIABLE}=1`);
  });

  it("names every command of the fixtures, and each name has a fixture", () => {
    const tags = new Set(lines("commands.jsonl").map(tagOf));
    assert.deepEqual([...tags].toSorted(), Object.values(RelayCommand).toSorted());
  });

  it("names the abort outcomes and routes the fixtures use", () => {
    const parsed = lines("commands.jsonl").map(line => JSON.parse(line));
    const aborts = parsed.flatMap(line => {
      const abort = abortSchema.safeParse(line);
      return abort.success ? [abort.data.abort.upstream] : [];
    });
    assert.deepEqual(new Set(aborts), new Set(Object.values(OnAbort)));
    const kinds = parsed.flatMap(line => {
      const request = requestSchema.safeParse(line);
      return request.success && request.data.request.route !== undefined && request.data.request.route !== null
        ? [kindOf(request.data.request.route)]
        : [];
    });
    assert.deepEqual(new Set(kinds), new Set(Object.values(ProxyRoute)));
  });

  it("decodes every answer of the fixtures", () => {
    const answers = createAnswerSchema(z);
    const types = lines("events.jsonl").map(line => answers.parse(line).type);
    assert.deepEqual([...new Set(types)].toSorted(), Object.values(RelayEvent).toSorted());
  });
});
