import assert from "node:assert/strict";
import { describe, it } from "node:test";

import * as z from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";
import { installColorScheme, themeMatches, underTheme } from "#web/parity/dom/color-scheme.ts";
import type { MatchMediaScope } from "#web/parity/dom/color-scheme.ts";
import { ParityMember } from "#web/parity/port.ts";
import { ColorThemeKind } from "#webview/window/schema/names.ts";

import { createFakeMedia } from "./fake-media.ts";
import { createFakePort } from "./fake-port.ts";

const isList = createGuard(z.custom<MediaQueryList>(value => value instanceof EventTarget));

function list(value: unknown) {
  if (!isList(value)) {
    throw new TypeError("Not a media query list");
  }

  return value;
}

const isChange = createGuard(z.object({ matches: z.boolean() }));
describe("matchMedia", () => {
  it("answers theme queries from VS Code and fires change on a switch", async () => {
    const fake = createFakePort({ [ParityMember.COLOR_THEME]: () => ({ kind: ColorThemeKind.Dark }) });
    const scope = { matchMedia: createFakeMedia({ width: 100 }).matchMedia };
    const uninstall = await installColorScheme({
      scope,
      port: fake.port
    });
    const dark = list(scope.matchMedia("(prefers-color-scheme: dark)"));
    const light = list(scope.matchMedia("( prefers-color-scheme : LIGHT )"));
    const contrast = list(scope.matchMedia("(prefers-contrast: more)"));
    assert.deepEqual([dark.matches, light.matches, contrast.matches], [true, false, false]);
    assert.equal(dark.media, "(prefers-color-scheme: dark)");

    const seen: boolean[] = [];
    dark.addEventListener("change", event => seen.push(isChange(event) && event.matches));
    const viaOnchange: boolean[] = [];
    light.onchange = event => viaOnchange.push(isChange(event) && event.matches);
    fake.emit(ParityMember.COLOR_THEME_CHANGED, { kind: ColorThemeKind.HighContrastLight });
    assert.deepEqual([dark.matches, light.matches, contrast.matches], [false, true, true]);
    assert.deepEqual(seen, [false]);
    assert.deepEqual(viaOnchange, [true]);

    fake.emit(ParityMember.COLOR_THEME_CHANGED, { kind: ColorThemeKind.Light });
    assert.equal(contrast.matches, false);
    assert.deepEqual(seen, [false]);
    uninstall();
    assert.equal(fake.listenerCount(ParityMember.COLOR_THEME_CHANGED), 0);
  });

  it("answers a theme feature anywhere in a query, and what is around it as the browser does", async () => {
    const fake = createFakePort({ [ParityMember.COLOR_THEME]: () => ({ kind: ColorThemeKind.Dark }) });
    const { matchMedia, resize } = createFakeMedia({ width: 100 });
    const scope = { matchMedia };
    const uninstall = await installColorScheme({
      scope,
      port: fake.port
    });
    assert.equal(list(scope.matchMedia("not (prefers-color-scheme: light)")).matches, true);
    const wide = list(scope.matchMedia("(prefers-color-scheme: dark) and (min-width: 50px)"));
    assert.equal(wide.matches, true);
    assert.equal(wide.media, "(prefers-color-scheme: dark) and (min-width: 50px)");

    const seen: boolean[] = [];
    wide.addEventListener("change", event => seen.push(isChange(event) && event.matches));
    resize(10);
    resize(60);
    fake.emit(ParityMember.COLOR_THEME_CHANGED, { kind: ColorThemeKind.Light });
    assert.deepEqual(seen, [false, true, false]);
    // In a light theme no width makes it match
    resize(10);
    resize(60);
    assert.deepEqual(seen, [false, true, false]);
    uninstall();
  });

  it("rewrites only the theme features a query may have", () => {
    const rows = [
      ["screen and (prefers-color-scheme:DARK)", "screen and (min-width: 0)"],
      ["((prefers-color-scheme: light)) or (prefers-contrast: more)", "((max-width: -1px)) or (max-width: -1px)"],
      ["(prefers-contrast: less), (prefers-contrast: no-preference)", "(max-width: -1px), (min-width: 0)"],
      ["not (prefers-contrast)", "not (max-width: -1px)"],
      // Neither depends on the theme: the first asks whether there is a preference, the second is no value of it
      ["(prefers-color-scheme)", "(prefers-color-scheme)"],
      ["(prefers-color-scheme: bogus)", "(prefers-color-scheme: bogus)"]
    ] as const;
    for (const [query, expected] of rows) {
      assert.equal(
        underTheme({
          query,
          kind: ColorThemeKind.Dark
        }),
        expected
      );
    }
  });

  it("answers whether there is any preference of contrast from the theme too", () => {
    const query = "( Prefers-Contrast )";
    assert.equal(
      underTheme({
        query,
        kind: ColorThemeKind.HighContrastLight
      }),
      "(min-width: 0)"
    );
    assert.equal(
      underTheme({
        query,
        kind: ColorThemeKind.Light
      }),
      "(max-width: -1px)"
    );
  });

  it("leaves other queries to the page's own matchMedia", async () => {
    const fake = createFakePort({ [ParityMember.COLOR_THEME]: () => ({ kind: ColorThemeKind.Light }) });
    const own = createFakeMedia({ width: 100 }).matchMedia("(min-width: 10px)");
    const scope: MatchMediaScope = { matchMedia: () => own };
    await installColorScheme({
      scope,
      port: fake.port
    });
    assert.equal(scope.matchMedia("(min-width: 10px)"), own);
  });

  it("matches the four kinds as the two schemes and two contrasts", () => {
    function row(kind: number) {
      return [
        ["prefers-color-scheme", "light"],
        ["prefers-color-scheme", "dark"],
        ["prefers-contrast", "more"],
        ["prefers-contrast", "no-preference"],
        ["prefers-contrast", "less"],
        ["prefers-color-scheme", "bogus"]
      ].map(([feature, value]) =>
        themeMatches({
          kind,
          feature: feature ?? "",
          value: value ?? ""
        })
      );
    }

    assert.deepEqual(row(ColorThemeKind.Light), [true, false, false, true, false, false]);
    assert.deepEqual(row(ColorThemeKind.Dark), [false, true, false, true, false, false]);
    assert.deepEqual(row(ColorThemeKind.HighContrast), [false, true, true, false, false, false]);
    assert.deepEqual(row(ColorThemeKind.HighContrastLight), [true, false, true, false, false, false]);
  });
});
