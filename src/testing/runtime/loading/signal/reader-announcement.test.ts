import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  announcementFile,
  announceReader,
  READER_FORMAT,
  READER_SUFFIX
} from "#runtime/host/signal/reader-announcement.cjs";
import { listenForSignals } from "#runtime/host/signal/signals.cjs";

const FIXTURE = fileURLToPath(new URL("../../../../../tooling/contract/signal/reader.json", import.meta.url));
interface ReaderFixture {
  suffix: string;
  envelopeFormat: number;
  announcement: Record<string, unknown>;
}
const fixture: ReaderFixture = JSON.parse(readFileSync(FIXTURE, "utf8"));

function scratch(context: { after: (cleanup: () => void) => void }) {
  const folder = mkdtempSync(path.join(tmpdir(), "vscode-svelte-reader-"));
  context.after(() =>
    rmSync(folder, {
      recursive: true,
      force: true
    })
  );
  return path.join(folder, "signal");
}

test("the announcement's name and newest format are the fixture's, which the Rust writer reads", () => {
  assert.equal(READER_SUFFIX, fixture.suffix);
  assert.equal(READER_FORMAT, fixture.envelopeFormat);
  assert.equal(announcementFile("signal"), `signal${fixture.suffix}`);
});

test("a listening reader announces itself in the fixture's shape and withdraws it when it stops", context => {
  const file = scratch(context);
  const stop = listenForSignals({
    onReconfigure() {},
    onReplace() {},
    log() {},
    file
  });
  const announced = JSON.parse(readFileSync(announcementFile(file), "utf8"));
  assert.deepEqual(Object.keys(announced).sort(), Object.keys(fixture.announcement).sort());
  assert.equal(announced.format, fixture.envelopeFormat);
  assert.equal(announced.pid, process.pid);
  stop();
  assert.equal(existsSync(announcementFile(file)), false);
});

test("a reader that stops leaves the announcement of the reader that started after it", context => {
  const file = scratch(context);
  const first = announceReader(file);
  const second = announceReader(file);
  const text = readFileSync(announcementFile(file), "utf8");
  first();
  assert.equal(readFileSync(announcementFile(file), "utf8"), text);
  second();
  assert.equal(existsSync(announcementFile(file)), false);
});

test("a reader that cannot write the announcement still starts and stops", () => {
  const withdraw = announceReader(path.join(tmpdir(), "vscode-svelte-no-such-folder", "signal"));
  assert.doesNotThrow(withdraw);
});

test("an announcement left by a crashed reader is replaced by the next one", context => {
  const file = scratch(context);
  writeFileSync(announcementFile(file), "{partly");
  const withdraw = announceReader(file);
  assert.equal(JSON.parse(readFileSync(announcementFile(file), "utf8")).pid, process.pid);
  withdraw();
});
