// What the loader does with a manifest that changes while the extension runs
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { noteCompanions, rewriteArguments, rewriteLinks } from "#runtime/companions/manifest/documented-ids.cjs";
import { createRequirements } from "#runtime/companions/manifest/requirements.cjs";
import { blockedReason } from "#runtime/companions/manifest/support.cjs";
import { messagesFor, translate } from "#runtime/companions/manifest/translate.cjs";

describe("the manifest's texts", () => {
  const translations = {
    "": {
      title: "Title",
      only: {
        message: "Default"
      }
    },
    he: {
      title: "כותרת"
    }
  };

  it("take the window's language over the default, and drop a key without a message", () => {
    const messages = messagesFor({
      translations,
      language: "he"
    });
    const manifest = {
      displayName: "%title%",
      description: "%only%",
      publisher: "%missing%",
      keywords: ["%title%", "100%"]
    };
    const translated = translate({
      value: manifest,
      messages
    });
    assert.deepEqual(translated, {
      displayName: "כותרת",
      description: "Default",
      keywords: ["כותרת", "100%"]
    });
  });
});

describe("what a changed manifest asks of the window", () => {
  function fake() {
    const installed: string[] = [];
    const activated: string[] = [];
    const logged: string[] = [];
    const meet = createRequirements({
      vscode: Object({
        version: "1.100.0",
        extensions: {
          getExtension(id: string) {
            return installed.includes(id)
              ? {
                  activate: async () => activated.push(id)
                }
              : undefined;
          }
        },
        commands: {
          async executeCommand(_command: string, id: string) {
            installed.push(id);
          }
        }
      }),
      log: message => logged.push(message)
    });
    return {
      meet,
      installed,
      activated,
      logged
    };
  }

  it("installs and activates a new dependency, and installs only new pack members", async () => {
    const { meet, installed, activated } = fake();
    assert.equal(await meet({ extensionPack: ["a.old"] }), false);
    assert.deepEqual(installed, []);
    const isAdded = await meet({
      extensionDependencies: ["a.needed"],
      extensionPack: ["a.old", "a.new"]
    });
    assert.equal(isAdded, true);
    assert.deepEqual(installed, ["a.needed", "a.new"]);
    assert.deepEqual(activated, ["a.needed"]);
  });

  it("says once that the running VS Code is older than engines asks", async () => {
    const { meet, logged } = fake();
    const manifest = {
      engines: {
        vscode: "^1.101.0"
      }
    };
    await meet(manifest);
    await meet(manifest);
    await meet({
      engines: {
        vscode: ">=1.99.0"
      }
    });
    assert.deepEqual(logged, ["engines.vscode asks for ^1.101.0, and this is VS Code 1.100.0"]);
  });
});

describe("where the extension's code runs", () => {
  function reason({ capabilities, isTrusted = true, scheme = "file", successor }: Record<string, unknown>) {
    return blockedReason({
      vscode: Object({
        workspace: {
          isTrusted,
          workspaceFolders: [
            {
              uri: {
                scheme
              }
            }
          ]
        }
      }),
      plan: Object({
        manifest: {
          capabilities
        },
        successor
      })
    });
  }

  it("is not an untrusted or virtual workspace the manifest refuses, nor after a rename", () => {
    const untrusted = {
      untrustedWorkspaces: {
        supported: false
      }
    };
    assert.equal(reason({ capabilities: untrusted }), undefined);
    assert.match(
      String(
        reason({
          capabilities: untrusted,
          isTrusted: false
        })
      ),
      /untrusted/u
    );
    const virtual = {
      virtualWorkspaces: {
        supported: false
      }
    };
    assert.equal(reason({ capabilities: virtual }), undefined);
    assert.match(
      String(
        reason({
          capabilities: virtual,
          scheme: "vscode-vfs"
        })
      ),
      /virtual/u
    );
    assert.match(
      String(
        reason({
          successor: {
            id: "me.next"
          }
        })
      ),
      /me\.next/u
    );
  });
});

describe("documented ids", () => {
  noteCompanions({
    id: "Me.sample",
    extensions: [
      {
        id: "Me.sample-hot-walkthroughs-1",
        kinds: ["walkthroughs"]
      },
      {
        id: "Me.sample-hot-configuration-2",
        kinds: ["configuration"]
      }
    ]
  });

  it("name the companion that holds what the command asks for", () => {
    assert.deepEqual(rewriteArguments(["workbench.action.openWalkthrough", "me.sample#start", false]), [
      "workbench.action.openWalkthrough",
      "Me.sample-hot-walkthroughs-1#start",
      false
    ]);
    assert.deepEqual(rewriteArguments(["workbench.action.openWalkthrough", { category: "me.sample#start" }]), [
      "workbench.action.openWalkthrough",
      { category: "Me.sample-hot-walkthroughs-1#start" }
    ]);
    assert.deepEqual(rewriteArguments(["workbench.action.openSettings", "@ext:me.sample,other.one port"]), [
      "workbench.action.openSettings",
      "@ext:Me.sample-hot-configuration-2,other.one port"
    ]);
  });

  it("leave other commands and other extensions as they are", () => {
    const other = ["workbench.action.openSettings", "@ext:other.one"];
    assert.deepEqual(rewriteArguments(other), other);
    const command = ["sample.run", "me.sample#start"];
    assert.deepEqual(rewriteArguments(command), command);
  });
});

describe("command: links in Markdown and HTML", () => {
  function link({ value, command = "workbench.action.openWalkthrough" }: { value: unknown; command?: string }) {
    return `command:${command}?${encodeURIComponent(JSON.stringify(value))}`;
  }

  it("name the companion of the latest plan, and others stay as written", () => {
    noteCompanions({
      id: "me.sample",
      extensions: [
        {
          id: "me.sample-hot-walkthroughs-1",
          kinds: ["walkthroughs"]
        }
      ]
    });
    const other = link({
      value: "me.sample#intro",
      command: "sample.run"
    });
    const markdown = `[Open](${link({ value: "me.sample#intro" })}) [Run](${other})`;
    assert.equal(
      rewriteLinks(markdown),
      `[Open](${link({ value: ["me.sample-hot-walkthroughs-1#intro"] })}) [Run](${other})`
    );
    noteCompanions({
      id: "me.sample",
      extensions: [
        {
          id: "me.sample-hot-walkthroughs-2",
          kinds: ["walkthroughs"]
        }
      ]
    });
    assert.match(rewriteLinks(`<a href="${link({ value: "me.sample#intro" })}">`), /walkthroughs-2%23intro/);
  });
});
