import { cpSync, existsSync, rmSync, statSync } from "node:fs";
import path from "node:path";

import { i18nProblems, syncManifestTranslations } from "#i18n/catalog.ts";
import type { ConfiguredExtension } from "#shared/config.ts";
import { entrypointsOf } from "#shared/entrypoints.ts";
import { checkManifest, Severity } from "#shared/manifest/contributions.ts";
import { PAGES_OUT_FOLDER, PUBLIC_FOLDER } from "#shared/protocol.ts";
import { sideEntrypointsOf, SideKind } from "#shared/side-entries.ts";
import type { SideEntry } from "#shared/side-entries.ts";
import { importHostVite } from "#shared/vite/own-vite.ts";

import { syncDeclarations } from "./declared/declarations.ts";
import { missingTargetsWarning } from "./externals/missing-targets.ts";
import { createShipment } from "./externals/shipment.ts";
import type { Shipment, Shipped } from "./externals/shipment.ts";
import { buildHost, HostTarget } from "./host-bundle.ts";
import type { BuiltHost } from "./host-bundle.ts";
import { buildPages } from "./pages/bundle.ts";
import type { BuiltPages } from "./pages/bundle.ts";
import { createPolyfills } from "./polyfills/polyfills.ts";
import type { Polyfills } from "./polyfills/polyfills.ts";
import { addedLine, missingWarnings } from "./polyfills/report.ts";
import { bundleSideEntries } from "./side/bundle.ts";
import { writeUninstallScript } from "./uninstall-script.ts";
import { webPlatformWarnings } from "./web-warnings.ts";

/** What {@link buildExtension} wrote. */
interface BuildResult {
  host: BuiltHost;
  /** What the manifest holds that is wrong but does not fail the build. */
  warnings: string[];
  /** With webviews only. */
  pages?: BuiltPages;
  /** The bundles of the entrypoints beside the host modules and pages. */
  side: BuiltSide[];
  /** The dependencies copied beside the Node bundles, for those that need their own files. */
  shipped: Shipped[];
}

/** One such entry's bundle. */
interface BuiltSide {
  kind: SideEntry["kind"];
  /** Absolute. */
  file: string;
  bytes: number;
}

/**
 * Builds the extension in `root` for packaging: the host entrypoints into one minified CommonJS bundle at the
 * manifest's `main`, on the Vite they run on in development, and each webview page into the pages' output folder, on
 * the extension's own Vite, and each `<name>.<kind>.ts` entry into a file of its own.
 */
export async function buildExtension({ root, config }: ConfiguredExtension) {
  const entrypoints = entrypointsOf(root);
  const sideEntries = sideEntrypointsOf(root);
  const hasCode = entrypoints.hosts.length > 0 || entrypoints.pages.length > 0;
  const isEmpty = !hasCode && sideEntries.length === 0;
  if (isEmpty) {
    throw new Error(`No entrypoints in ${entrypoints.folder}`);
  }

  const { skipped } = await syncDeclarations({
    root,
    config
  });
  syncManifestTranslations(root);
  const problems = i18nProblems(root);
  if (problems.length > 0) {
    const lines = problems.map(({ locale, key, reason }) => `  ${locale}: ${key} (${reason})`);
    throw new Error(["The catalogs in _locales are inconsistent:", ...lines].join("\n"));
  }

  const warnings = manifestWarnings(root);
  if (skipped !== undefined) {
    warnings.push(skipped);
  }

  const shipment = createShipment({
    root,
    listed: config.shippedDependencies
  });
  const polyfills = createPolyfills({
    root,
    config
  });
  // An extension of side entries alone, such as a renderer, has no `main` to write
  const host = hasCode
    ? await buildHost({
        vite: await importHostVite(),
        root,
        config,
        entrypoints,
        shipment,
        polyfills
      })
    : { bundles: [] };
  const side = await buildSide({
    root,
    config,
    entries: sideEntries,
    shipment,
    polyfills
  });
  const shipped = await shipment.write();
  writeUninstallScript(root);
  warnings.push(...platformWarnings(shipped));
  warnings.push(
    ...webPlatformWarnings({
      hasWebBundle: host.bundles.some(({ target }) => target === HostTarget.WEB),
      shipped
    })
  );

  const built: BuildResult = {
    host,
    side,
    shipped,
    warnings
  };
  if (entrypoints.pages.length === 0) {
    copyPublicFiles(root);
  } else {
    built.pages = await buildPages({
      root,
      config,
      entrypoints,
      polyfills
    });
  }

  warnings.push(...missingWarnings(polyfills));
  const added = addedLine(polyfills);
  if (added !== undefined) {
    console.log(added);
  }

  return built;
}

/** The native files come from `node_modules` as installed, which is for this machine's platform alone. */
function platformWarnings(shipped: readonly Shipped[]) {
  const names = [
    ...new Set(shipped.filter(({ isPlatformSpecific }) => isPlatformSpecific).flatMap(({ names }) => names))
  ];
  return missingTargetsWarning({
    names,
    present: [`${process.platform}-${process.arch}`]
  });
}

/** What {@link buildSide} works on. */
interface SideBundles extends ConfiguredExtension {
  entries: readonly SideEntry[];
  shipment: Shipment;
  polyfills: Polyfills;
}

/** Bundles the side entries into their folders, emptied first of what an earlier build or `dev` left. */
async function buildSide({ root, config, entries, shipment, polyfills }: SideBundles) {
  // A plugin's folder is in `node_modules`, where its builder checks what it may replace
  const owned = entries.filter(({ kind }) => kind !== SideKind.TYPESCRIPT_PLUGIN);
  for (const folder of new Set(owned.map(({ output }) => path.dirname(output)))) {
    rmSync(path.join(root, folder), {
      recursive: true,
      force: true
    });
  }
  await bundleSideEntries({
    root,
    config,
    entries,
    isDev: false,
    shipment,
    polyfills
  });
  return entries.map(({ kind, output }) => {
    const file = path.join(root, output);
    return {
      kind,
      file,
      bytes: statSync(file).size
    };
  }) satisfies BuiltSide[];
}

/**
 * What the manifest holds that is wrong; the build stops for a file it names that is missing or a setting that is
 * malformed, and goes on after the rest.
 */
function manifestWarnings(root: string) {
  const problems = checkManifest(root);
  const errors = problems.filter(({ severity }) => severity === Severity.ERROR);
  if (errors.length > 0) {
    throw new Error(errors.map(({ message }) => message).join("\n"));
  }

  return problems.map(({ message }) => message);
}

/** Without pages for Vite to copy them with, the public files still ship where a webview of the host loads them. */
function copyPublicFiles(root: string) {
  const source = path.join(root, PUBLIC_FOLDER);
  if (!existsSync(source)) {
    return;
  }

  const folder = path.join(root, PAGES_OUT_FOLDER);
  rmSync(folder, {
    recursive: true,
    force: true
  });
  cpSync(source, folder, { recursive: true });
}
