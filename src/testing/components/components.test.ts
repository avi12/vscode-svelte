// The markup the components give assistive technology, as the server renders it
import assert from "node:assert/strict";
import { test } from "node:test";

import { createRawSnippet } from "svelte";
import { render } from "svelte/server";

import { useSvelteComponents } from "./svelte-hooks.ts";

useSvelteComponents();
const { default: Button } = await import("#components/forms/Button.svelte");
const { default: SegmentedControl } = await import("#components/forms/SegmentedControl.svelte");
const { default: TextArea } = await import("#components/forms/TextArea.svelte");
const { default: Menu } = await import("#components/navigation/Menu.svelte");
const { default: TextField } = await import("#components/forms/TextField.svelte");
const { default: Table } = await import("#components/navigation/Table.svelte");
const { default: TreeList } = await import("#components/forms/tree/TreeList.svelte");

function text(content: string) {
  return createRawSnippet(() => ({ render: () => `<span>${content}</span>` }));
}

test("children, text mixed with elements, take the place of a control's `label`", () => {
  const { body } = render(TextField, {
    props: {
      children: createRawSnippet(() => ({ render: () => `<span>Your <b>name</b></span>` }))
    }
  });
  assert.match(body, /<label[^>]*>.*Your <b>name<\/b>.*<\/label>/su);
});

test("a `TreeSelect` choice in no group is styled as a heading unless it is a row", () => {
  const { body } = render(TreeList, {
    props: {
      entries: [
        {
          value: "alone",
          label: "Alone"
        },
        {
          value: "row",
          label: "Row",
          isRow: true
        }
      ],
      value: undefined,
      isExpanded: () => false,
      setExpanded() {},
      choose() {}
    }
  });
  const [alone = "", row = ""] = body.match(/<button[^>]*>/gu) ?? [];
  assert.match(alone, /class="[^"]*\bheading\b/u);
  assert.doesNotMatch(row, /class="[^"]*\bheading\b/u);
});

test("a button carries its appearance and does not submit", () => {
  const { body } = render(Button, {
    props: {
      appearance: "icon",
      children: text("x")
    }
  });
  assert.match(body, /<button[^>]*class="vscode-svelte-control icon[^"]*"/);
  assert.match(body, /type="button"/);
});

test("a segmented control is a named radio group with the value checked", () => {
  const { body } = render(SegmentedControl, {
    props: {
      label: "Send to",
      value: "b",
      options: [
        {
          value: "a",
          label: "A"
        },
        {
          value: "b",
          label: "B"
        }
      ]
    }
  });
  assert.match(body, /aria-label="Send to" role="radiogroup"/);
  assert.equal(body.match(/type="radio"/g)?.length, 2);
  assert.match(body, /<input[^>]* checked[^>]*value="b"/);
});

test("a text area keeps a hidden label tied to it", () => {
  const { body } = render(TextArea, {
    props: {
      label: "Reply",
      hideLabel: true,
      autoGrow: true
    }
  });
  const id =
    /<label class="vscode-svelte-visually-hidden[^"]*" for="([^"]+)">(?:<!--[^>]*-->)*Reply(?:<!--[^>]*-->)*<\/label>/.exec(
      body
    )?.[1];
  assert.ok(id);
  assert.match(body, new RegExp(`<textarea[^>]*id="${id}"`));
  assert.match(body, /<textarea[^>]*rows="1"/);
});

test("a menu's button opens its popover menu", () => {
  const { body } = render(Menu, {
    props: {
      label: "Model",
      trigger: text("m"),
      children: text("items")
    }
  });
  const target = /popovertarget="([^"]+)"/.exec(body)?.[1];
  assert.ok(target);
  assert.match(body, /aria-haspopup="menu"/);
  assert.match(body, new RegExp(`<div id="${target}"[^>]*popover="auto" role="menu"`));
});

test("a table has a caption only when given one", () => {
  const props = {
    columns: [
      {
        key: "name",
        label: "Name"
      }
    ],
    rows: [{ name: "a" }]
  };
  assert.doesNotMatch(render(Table, { props }).body, /<caption/);
  const hidden = render(Table, {
    props: {
      ...props,
      caption: "Files",
      hideCaption: true
    }
  });
  assert.match(
    hidden.body,
    /<caption class="vscode-svelte-visually-hidden[^"]*">(?:<!--[^>]*-->)*Files(?:<!--[^>]*-->)*<\/caption>/
  );
});
