// What the controls give assistive technology: every one is named, and a control built without a name is found
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { basename } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { createRawSnippet } from "svelte";
import { render } from "svelte/server";

import { findUnnamedControls } from "./accessible-names.ts";
import { useSvelteComponents } from "./svelte-hooks.ts";

useSvelteComponents();
const { default: Badge } = await import("#components/feedback/Badge.svelte");
const { default: LiveRegion } = await import("#components/feedback/LiveRegion.svelte");
const { default: ProgressBar } = await import("#components/feedback/ProgressBar.svelte");
const { default: ProgressRing } = await import("#components/feedback/ProgressRing.svelte");
const { default: Button } = await import("#components/forms/Button.svelte");
const { default: Checkbox } = await import("#components/forms/Checkbox.svelte");
const { default: IconButton } = await import("#components/forms/IconButton.svelte");
const { default: RadioGroup } = await import("#components/forms/RadioGroup.svelte");
const { default: SegmentedControl } = await import("#components/forms/SegmentedControl.svelte");
const { default: Select } = await import("#components/forms/Select.svelte");
const { default: TextArea } = await import("#components/forms/TextArea.svelte");
const { default: TextField } = await import("#components/forms/TextField.svelte");
const { default: TreeSelect } = await import("#components/forms/TreeSelect.svelte");
const { default: Divider } = await import("#components/navigation/Divider.svelte");
const { default: Link } = await import("#components/navigation/Link.svelte");
const { default: Table } = await import("#components/navigation/Table.svelte");
const { default: Samples } = await import("./fixtures/Samples.svelte");

const COMPONENTS_FOLDER = fileURLToPath(new URL("../../components/", import.meta.url));
const OPTIONS = [
  {
    value: "a",
    label: "A"
  },
  {
    value: "b",
    label: "B"
  }
];

function text(content: string) {
  return createRawSnippet(() => ({ render: () => `<span>${content}</span>` }));
}

function icon() {
  return createRawSnippet(() => ({ render: () => `<svg aria-hidden="true"></svg>` }));
}

function renderButtons() {
  const plain = render(Button, {
    props: {
      children: text("Send")
    }
  }).body;
  const iconOnly = render(Button, {
    props: {
      appearance: "icon",
      label: "Close",
      children: icon()
    }
  }).body;
  return plain + iconOnly;
}

function renderIconButton() {
  const props = {
    label: "Close",
    children: icon()
  };
  return render(IconButton, { props }).body;
}

function renderTable() {
  const columns = [
    {
      key: "name",
      label: "Name"
    }
  ];
  return render(Table, {
    props: {
      caption: "Files",
      columns,
      rows: [{ name: "a" }]
    }
  }).body;
}

function samples() {
  return render(Samples, {
    props: {}
  }).body;
}

/** One rendering of each component, built the way a page author is told to build it. */
const SAMPLES = new Map([
  [
    "Badge",
    () =>
      render(Badge, {
        props: {
          children: text("3")
        }
      }).body
  ],
  [
    "LiveRegion",
    () =>
      render(LiveRegion, {
        props: {
          children: text("Working")
        }
      }).body
  ],
  [
    "ProgressBar",
    () =>
      render(ProgressBar, {
        props: {
          label: "Loading"
        }
      }).body
  ],
  [
    "ProgressRing",
    () =>
      render(ProgressRing, {
        props: {
          label: "Loading"
        }
      }).body
  ],
  ["Button", () => renderButtons()],
  ["IconButton", () => renderIconButton()],
  [
    "Checkbox",
    () =>
      render(Checkbox, {
        props: {
          children: text("Wrap")
        }
      }).body
  ],
  [
    "RadioGroup",
    () =>
      render(RadioGroup, {
        props: {
          label: "Mode",
          options: OPTIONS
        }
      }).body
  ],
  [
    "SegmentedControl",
    () =>
      render(SegmentedControl, {
        props: {
          label: "Send to",
          options: OPTIONS
        }
      }).body
  ],
  [
    "Select",
    () =>
      render(Select, {
        props: {
          label: "Model",
          options: OPTIONS
        }
      }).body
  ],
  [
    "TreeSelect",
    () =>
      render(TreeSelect, {
        props: {
          label: "Model",
          options: [
            {
              label: "Agent",
              options: OPTIONS
            }
          ]
        }
      }).body
  ],
  [
    "TextArea",
    () =>
      render(TextArea, {
        props: {
          label: "Reply"
        }
      }).body
  ],
  [
    "TextField",
    () =>
      render(TextField, {
        props: {
          label: "Name"
        }
      }).body
  ],
  [
    "Divider",
    () =>
      render(Divider, {
        props: {}
      }).body
  ],
  [
    "Link",
    () =>
      render(Link, {
        props: {
          href: "https://example.com",
          children: text("Docs")
        }
      }).body
  ],
  ["Table", () => renderTable()],
  ["Menu", samples],
  ["MenuItem", samples],
  ["Tabs", samples]
]);

/**
 * Parts of other components, which the samples of those cover: `Field` wraps `TextField`, `TextArea` and `Select`;
 * `TreeSelect` draws `OptionContent` and `TreeList`.
 */
const INTERNAL = new Set(["Field", "OptionContent", "TreeList"]);

function componentNames() {
  return readdirSync(COMPONENTS_FOLDER, {
    recursive: true,
    encoding: "utf8"
  })
    .filter(file => file.endsWith(".svelte"))
    .map(file => basename(file, ".svelte"));
}

test("every component has a sample here, so a new one cannot skip the check", () => {
  assert.deepEqual(
    componentNames().filter(name => !SAMPLES.has(name) && !INTERNAL.has(name)),
    []
  );
});

for (const [name, sample] of SAMPLES) {
  test(`${name} gives every control in it an accessible name`, () => {
    assert.deepEqual(findUnnamedControls(sample()), []);
  });
}

test("the check finds a control with no name", () => {
  const html = `<button type="button"><svg aria-hidden="true"></svg></button><input type="text"><a href="#">here</a>`;
  assert.deepEqual(findUnnamedControls(html), ['<button type="button">', '<input type="text">']);
  assert.deepEqual(findUnnamedControls(`<label>Name <input type="text"></label>`), []);
  assert.deepEqual(findUnnamedControls(`<label for="x">Name</label><input id="x">`), []);
});

test("an icon button takes its name from label, and a description rides along", () => {
  const { body } = render(Button, {
    props: {
      appearance: "icon",
      label: "History",
      description: "Opens the recent chats",
      children: icon()
    }
  });
  assert.match(body, /aria-label="History"/);
  assert.match(body, /aria-description="Opens the recent chats"/);
});

test("a link, a checkbox and a menu item take a label and a description too", () => {
  const link = render(Link, {
    props: {
      href: "#",
      label: "Docs for the API",
      description: "Opens the browser",
      children: text("here")
    }
  }).body;
  assert.match(link, /aria-label="Docs for the API"/);
  assert.match(link, /aria-description="Opens the browser"/);
  const box = render(Checkbox, {
    props: {
      description: "Wraps long lines",
      children: text("Wrap")
    }
  }).body;
  assert.match(box, /aria-description="Wraps long lines"/);
  assert.match(samples(), /aria-label="Fast"/);
});

test("only the selected tab controls the panel, and a menu's button controls its menu", () => {
  const body = samples();
  assert.equal(body.match(/aria-controls="[^"]*-panel"/g)?.length, 1);
  const menu = /aria-controls="([^"]+)"[^>]*aria-expanded/.exec(body)?.[1];
  assert.ok(menu);
  assert.match(body, new RegExp(`<div id="${menu}"[^>]*role="menu"`));
});

test("a live region is a status unless it is a log or an alert", () => {
  const status = render(LiveRegion, {
    props: {
      children: text("Working")
    }
  }).body;
  assert.match(status, /role="status"/);
  const log = render(LiveRegion, {
    props: {
      role: "log",
      atomic: true,
      children: text("Hi")
    }
  }).body;
  assert.match(log, /aria-atomic="true"/);
  assert.match(log, /role="log"/);
});
