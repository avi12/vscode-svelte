import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ExtensionInstallType } from "#web/chrome/shell/management-types.ts";
import type { ExtensionInfo } from "#web/chrome/shell/management-types.ts";

import { createFake } from "./fake-host.ts";

function extension({ id, isBuiltin = false }: { id: string; isBuiltin?: boolean }) {
  return {
    id,
    uri: `file:///extensions/${id}`,
    packageJSON: {
      name: id.split(".")[1],
      displayName: `The ${id}`,
      description: `About ${id}`,
      version: "1.2.3",
      publisher: id.split(".")[0],
      isBuiltin
    }
  };
}

async function settle() {
  await new Promise<void>(resolve => {
    setImmediate(resolve);
  });
}

describe("management", () => {
  it("lists the extensions in Chrome's shape, with the publisher as vendor and built-ins as other", async () => {
    const fake = createFake();
    fake.extensionList.push(
      extension({ id: "me.mine" }),
      extension({
        id: "vscode.git",
        isBuiltin: true
      })
    );
    const { web } = fake.generation({ id: "me.mine" });
    const all = await web.chrome.management.getAll();
    assert.deepEqual(
      all.map(({ id, installType, vendor, enabled }) => ({
        id,
        installType,
        vendor,
        enabled
      })),
      [
        {
          id: "me.mine",
          installType: ExtensionInstallType.NORMAL,
          vendor: "me",
          enabled: true
        },
        {
          id: "vscode.git",
          installType: ExtensionInstallType.OTHER,
          vendor: "vscode",
          enabled: true
        }
      ]
    );
    const found = await web.chrome.management.get("VSCODE.GIT");
    assert.equal(found.name, "The vscode.git");
    assert.equal(found.version, "1.2.3");
    assert.equal(found.description, "About vscode.git");
    await assert.rejects(web.chrome.management.get("nobody.here"), /Failed to find extension with id nobody.here/u);
  });

  it("tells an install, a disable and an enable of an extension, and an uninstall by its folder being gone", async () => {
    const fake = createFake();
    const mine = extension({ id: "me.mine" });
    const other = extension({ id: "pub.other" });
    const gone = extension({ id: "pub.gone" });
    fake.extensionList.push(mine, other, gone);
    fake.files.set(other.uri, null);
    const { web } = fake.generation({ id: "me.mine" });
    const told: string[] = [];
    const { management } = web.chrome;
    management.onInstalled.addListener(({ id }: ExtensionInfo) => told.push(`installed ${id}`));
    management.onUninstalled.addListener((id: string) => told.push(`uninstalled ${id}`));
    management.onEnabled.addListener(({ id, enabled }: ExtensionInfo) => told.push(`enabled ${id} ${enabled}`));
    management.onDisabled.addListener(({ id, enabled }: ExtensionInfo) => told.push(`disabled ${id} ${enabled}`));

    const fresh = extension({ id: "pub.fresh" });
    fake.extensionList.push(fresh);
    fake.changeExtensions();
    await settle();
    fake.extensionList.splice(fake.extensionList.indexOf(other), 1);
    fake.changeExtensions();
    await settle();
    fake.extensionList.splice(fake.extensionList.indexOf(gone), 1);
    fake.changeExtensions();
    await settle();
    fake.extensionList.push(other);
    fake.changeExtensions();
    await settle();
    assert.deepEqual(told, [
      "installed pub.fresh",
      "disabled pub.other false",
      "uninstalled pub.gone",
      "enabled pub.other true"
    ]);
  });

  it("watches the list only while a listener exists, and not after the generation ends", async () => {
    const fake = createFake();
    const generation = fake.generation({ id: "me.mine" });
    const { onInstalled } = generation.web.chrome.management;
    const told: string[] = [];
    function listener({ id }: ExtensionInfo) {
      told.push(id);
    }
    onInstalled.addListener(listener);
    onInstalled.removeListener(listener);
    fake.extensionList.push(extension({ id: "pub.late" }));
    fake.changeExtensions();
    await settle();
    assert.deepEqual(told, []);
    onInstalled.addListener(listener);
    generation.end();
    fake.extensionList.push(extension({ id: "pub.later" }));
    fake.changeExtensions();
    await settle();
    assert.deepEqual(told, []);
  });
});
