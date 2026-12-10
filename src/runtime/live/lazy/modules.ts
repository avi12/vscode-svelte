// The modules the surfaces are made of, each required when first asked for, so one that swapped in since is the one used

import type * as documentedIdsTypes from "#runtime/companions/manifest/documented-ids.ts";
import type * as contributionsTypes from "#runtime/entrypoints/contributions.ts";
import type * as backupsTypes from "#runtime/live/custom/backups.ts";
import type * as customEditorsTypes from "#runtime/live/custom/custom-editors.ts";
import type * as ownTypes from "#runtime/live/extensions/own.ts";
import type * as generationTypes from "#runtime/live/generation/generation.ts";
import type * as registryTypes from "#runtime/live/handles/registry.ts";
import type * as indexTypes from "#runtime/live/kept/index.ts";
import type * as progressTypes from "#runtime/live/operations/progress.ts";
import type * as operationsTypes from "#runtime/live/operations/registry.ts";
import type * as insetsTypes from "#runtime/live/surfaces/insets.ts";
import type * as orphanPanelsTypes from "#runtime/live/surfaces/orphan-panels.ts";
import type * as surfacesTypes from "#runtime/live/surfaces/surfaces.ts";
import type * as viewsTypes from "#runtime/live/surfaces/views.ts";
import type * as commandLinksTypes from "#runtime/live/webviews/command-links.ts";
import type * as documentOptionsTypes from "#runtime/live/webviews/document-options.ts";
import type * as clientsTypes from "#runtime/live/webviews/page-client/clients.ts";
import type * as shownPagesTypes from "#runtime/live/webviews/shown-pages.ts";
import type * as generationClockTypes from "#runtime/relay/generation-clock.ts";

/** The module as it is now, loaded at the first call. */
export function generationModule() {
  const loaded: typeof generationTypes = require("#runtime/live/generation/generation.ts");
  return loaded;
}

/** The module as it is now, loaded at the first call. */
export function generationClockModule() {
  const loaded: typeof generationClockTypes = require("#runtime/relay/generation-clock.ts");
  return loaded;
}

/** The module as it is now, loaded at the first call. */
export function registryModule() {
  const loaded: typeof registryTypes = require("#runtime/live/handles/registry.ts");
  return loaded;
}

/** The module as it is now, loaded at the first call. */
export function operationsModule() {
  const loaded: typeof operationsTypes = require("#runtime/live/operations/registry.ts");
  return loaded;
}

/** The module as it is now, loaded at the first call. */
export function commandLinksModule() {
  const loaded: typeof commandLinksTypes = require("#runtime/live/webviews/command-links.ts");
  return loaded;
}

/** The module as it is now, loaded at the first call. */
export function shownPagesModule() {
  const loaded: typeof shownPagesTypes = require("#runtime/live/webviews/shown-pages.ts");
  return loaded;
}

/** The module as it is now, loaded at the first call. */
export function clientsModule() {
  const loaded: typeof clientsTypes = require("#runtime/live/webviews/page-client/clients.ts");
  return loaded;
}

/** The module as it is now, loaded at the first call. */
export function documentOptionsModule() {
  const loaded: typeof documentOptionsTypes = require("#runtime/live/webviews/document-options.ts");
  return loaded;
}

/** The module as it is now, loaded at the first call. */
export function surfacesModule() {
  const loaded: typeof surfacesTypes = require("#runtime/live/surfaces/surfaces.ts");
  return loaded;
}

/** The module as it is now, loaded at the first call. */
export function backupsModule() {
  const loaded: typeof backupsTypes = require("#runtime/live/custom/backups.ts");
  return loaded;
}

/** The module as it is now, loaded at the first call. */
export function orphanPanelsModule() {
  const loaded: typeof orphanPanelsTypes = require("#runtime/live/surfaces/orphan-panels.ts");
  return loaded;
}

/** The module as it is now, loaded at the first call. */
export function keptModule() {
  const loaded: typeof indexTypes = require("#runtime/live/kept/index.ts");
  return loaded;
}

/** The module as it is now, loaded at the first call. */
export function contributionsModule() {
  const loaded: typeof contributionsTypes = require("#runtime/entrypoints/contributions.ts");
  return loaded;
}

/** The module as it is now, loaded at the first call. */
export function viewsModule() {
  const loaded: typeof viewsTypes = require("#runtime/live/surfaces/views.ts");
  return loaded;
}

/** The module as it is now, loaded at the first call. */
export function customEditorsModule() {
  const loaded: typeof customEditorsTypes = require("#runtime/live/custom/custom-editors.ts");
  return loaded;
}

/** The module as it is now, loaded at the first call. */
export function insetsModule() {
  const loaded: typeof insetsTypes = require("#runtime/live/surfaces/insets.ts");
  return loaded;
}

/** The module as it is now, loaded at the first call. */
export function ownModule() {
  const loaded: typeof ownTypes = require("#runtime/live/extensions/own.ts");
  return loaded;
}

/** The module as it is now, loaded at the first call. */
export function documentedIdsModule() {
  const loaded: typeof documentedIdsTypes = require("#runtime/companions/manifest/documented-ids.ts");
  return loaded;
}

/** The module as it is now, loaded at the first call. */
export function progressModule() {
  const loaded: typeof progressTypes = require("#runtime/live/operations/progress.ts");
  return loaded;
}
