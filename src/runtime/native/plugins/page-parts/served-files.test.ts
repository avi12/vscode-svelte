import assert from "node:assert/strict";
import { test } from "node:test";

import { FILE_ORIGIN, sheetOfServer, textModule } from "./served-files.ts";

const ROOT = "C:/ext/entrypoints";

test("names a file from the folder of the sheet, whatever quotes stand around it", () => {
  const css = [
    `a { background: url(${FILE_ORIGIN}/panel/sub/y.svg) }`,
    `b { background: url( "${FILE_ORIGIN}/panel/it's (1).svg?raw#z" ) }`,
    `c { background: image-set('${FILE_ORIGIN}/@fs/C:/ext/kit/x.png' 1x, url('${FILE_ORIGIN}/a.png') 2x) }`,
    "d { background: url(/public.svg) }"
  ].join("\n");
  assert.equal(
    sheetOfServer({
      css,
      root: ROOT,
      servedAs: `${ROOT}/panel/style.css`
    }),
    [
      'a { background: url("sub/y.svg") }',
      `b { background: url("it's (1).svg?raw#z" ) }`,
      'c { background: image-set(url("../../kit/x.png") 1x, url("../a.png") 2x) }',
      "d { background: url(/public.svg) }"
    ].join("\n")
  );
});

test("a file outside the root keeps the shape its system's paths have", () => {
  assert.equal(
    sheetOfServer({
      css: `a { background: url(${FILE_ORIGIN}/@fs/home/me/kit/x.svg) }`,
      root: "/home/me/ext/entrypoints",
      servedAs: "/home/me/ext/entrypoints/style.css"
    }),
    'a { background: url("../../kit/x.svg") }'
  );
});

test("the text of a sheet names its files, public ones too, on the server that sent it", async () => {
  const code = textModule({
    css: `a { background: url("${FILE_ORIGIN}/panel/a b.svg"), url(/icons/pub.svg), url('//example.com/x.svg') }`,
    root: ROOT
  });
  const evaluated = code.replaceAll("import.meta.url", '"http://localhost:1/@m/0/style.css"');
  const { default: text } = await import(`data:text/javascript,${encodeURIComponent(evaluated)}`);
  assert.equal(
    text,
    "a { background: " +
      'url("http://localhost:1/@file/C:/ext/entrypoints/panel/a%20b.svg"), ' +
      "url(http://localhost:1/icons/pub.svg), url('//example.com/x.svg') }"
  );
  assert.equal(
    textModule({
      css: "a { color: red }",
      root: ROOT
    }),
    'export default "a { color: red }";'
  );
});
