import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { resolveDocLink, resolveDocLinks } from "./resolve.generated.ts";

const vendor = {
  url: "https://learn.example/shape",
  label: "InputSystemCursorShape"
};

describe("resolveDocLink", () => {
  it("prefers the exact MDN anchor of a value, labelled by what it points to", () => {
    assert.deepEqual(
      resolveDocLink({
        subject: {
          domain: "css",
          name: "flex",
          parent: "display"
        }
      }),
      {
        url: "https://developer.mozilla.org/docs/Web/CSS/display#flex",
        label: "MDN: display flex"
      }
    );
  });

  it("falls to the WinUI page when MDN has no anchor, then to the MDN property page", () => {
    assert.equal(
      resolveDocLink({
        subject: {
          domain: "css",
          name: "move",
          parent: "cursor"
        },
        vendor
      })?.label,
      "InputSystemCursorShape"
    );
    assert.equal(
      resolveDocLink({
        subject: {
          domain: "css",
          name: "move",
          parent: "cursor"
        }
      })?.url,
      "https://developer.mozilla.org/docs/Web/CSS/cursor"
    );
  });

  it("gives a plugin-only property no MDN link", () => {
    assert.equal(
      resolveDocLink({
        subject: {
          domain: "css",
          name: "x",
          parent: "-winui-shadow"
        }
      }),
      undefined
    );
  });

  it("resolves HTML attributes and elements", () => {
    assert.match(
      resolveDocLink({
        subject: {
          domain: "html",
          name: "type",
          parent: "input"
        }
      })?.url ?? "",
      /Elements\/input#type$/u
    );
    assert.match(
      resolveDocLink({
        subject: {
          domain: "html",
          name: "disabled",
          parent: "input"
        }
      })?.url ?? "",
      /Elements\/input$/u
    );
    assert.equal(
      resolveDocLink({
        subject: {
          domain: "html",
          name: "my-tag"
        }
      }),
      undefined
    );
  });

  it("resolves JS and DOM members, and falls back to the interface page", () => {
    assert.equal(
      resolveDocLink({
        subject: {
          domain: "js",
          name: "closest",
          parent: "Element"
        }
      })?.label,
      "MDN: Element.closest"
    );
    assert.equal(
      resolveDocLink({
        subject: {
          domain: "js",
          name: "map",
          parent: "Array"
        }
      })?.label,
      "MDN: Array.map"
    );
    assert.equal(
      resolveDocLink({
        subject: {
          domain: "js",
          name: "unknownThing",
          parent: "Array"
        }
      })?.label,
      "MDN: Array"
    );
    assert.equal(
      resolveDocLink({
        subject: {
          domain: "js",
          name: "x",
          parent: "Nope"
        }
      }),
      undefined
    );
  });
});

describe("resolveDocLinks", () => {
  it("shows the web page and the vendor page together, web first", () => {
    const vendor = {
      url: "https://learn.example/shape",
      label: "WinUI: Shape.SizeAll"
    };
    const links = resolveDocLinks({
      subject: {
        domain: "css",
        name: "move",
        parent: "cursor"
      },
      vendors: [vendor]
    });
    assert.deepEqual(
      links.map(link => link.label),
      ["MDN: cursor", "WinUI: Shape.SizeAll"]
    );
  });

  it("keeps only the vendor page for a plugin-only symbol", () => {
    const vendor = {
      url: "https://learn.example/x",
      label: "X"
    };
    assert.deepEqual(
      resolveDocLinks({
        subject: {
          domain: "css",
          name: "a",
          parent: "-x-y"
        },
        vendors: [vendor]
      }),
      [vendor]
    );
  });
});
