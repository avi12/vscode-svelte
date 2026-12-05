// The curated rows joined with what is enumerated and what is exported
import { chromeSnapshot } from "./enumerate/chrome.ts";
import { createExportCheck } from "./enumerate/exports.ts";
import { vscodeMembers } from "./enumerate/vscode.ts";
import { webGlobals } from "./enumerate/web.ts";
import { CONTEXT } from "./map/vscode/context.ts";
import { ENVIRONMENT } from "./map/vscode/env.ts";
import { Tier } from "./map/vscode/kinds.ts";
import type { Namespaces, Row } from "./map/vscode/kinds.ts";
import { TOOLING } from "./map/vscode/tooling.ts";
import { VALUES } from "./map/vscode/values.ts";
import { WINDOW } from "./map/vscode/window.ts";
import { WORKSPACE } from "./map/vscode/workspace.ts";
import { EXCLUSIONS } from "./map/web/areas.ts";
import { CHROME_AREAS } from "./map/web/chrome.ts";
import { PLATFORM_AREAS } from "./map/web/platform.ts";
import { SERVICE_AREAS } from "./map/web/services.ts";

export const Status = {
  IMPLEMENTED: "implemented",
  PAGE_BRIDGE: "page bridge only",
  NATIVE: "native in host",
  IN_PROGRESS: "in progress",
  MISSING: "not yet",
  AS_IS: "as is"
} as const;

const PAGE_BRIDGE_CLAIM = "window.";
const CHROME_CLAIM = /^(web|page)\.chrome\./;

export const AREAS = [...PLATFORM_AREAS, ...SERVICE_AREAS];
const NAMESPACE_FILES: readonly Namespaces[] = [WINDOW, WORKSPACE, ENVIRONMENT, CONTEXT, TOOLING, VALUES];

export function claimsOf({ has = "" }: { has?: string | undefined }) {
  return has.split(" ").filter(Boolean);
}

export function statusOf(row: Row) {
  const claims = claimsOf(row);
  if (claims.some(claim => !claim.startsWith(PAGE_BRIDGE_CLAIM))) {
    return Status.IMPLEMENTED;
  }

  if (claims.length > 0) {
    return Status.PAGE_BRIDGE;
  }

  if (row.tier === Tier.AS_IS) {
    return Status.AS_IS;
  }

  return row.native === true ? Status.NATIVE : Status.MISSING;
}

function idOf({ namespace, name }: { namespace: string; name: string }) {
  return namespace === "vscode" ? name : `${namespace}.${name}`;
}

export function buildModel() {
  const rows = NAMESPACE_FILES.flatMap(file =>
    Object.entries(file).flatMap(([namespace, members]) =>
      Object.entries(members).map(([name, row]) => ({
        id: idOf({
          namespace,
          name
        }),
        namespace,
        name,
        row
      }))
    )
  );
  const globals = webGlobals();
  const classified = globals.names.map(name => {
    const exclusion = EXCLUSIONS.find(rule => rule.globals.test(name));
    return {
      name,
      exclusion,
      areas: exclusion ? [] : AREAS.filter(area => area.globals.test(name))
    };
  });
  const isExported = createExportCheck();
  const snapshot = chromeSnapshot();
  const chromeNamespaces = Object.entries(snapshot.namespaces).map(([namespace, members]) => ({
    namespace,
    members,
    area: CHROME_AREAS[namespace],
    isStarted: isExported(`web.chrome.${namespace}`),
    implemented: members.filter(member => isExported(`web.chrome.${namespace}.${member}`))
  }));

  return {
    members: vscodeMembers(),
    rows,
    globals,
    classified,
    isExported,
    chromeVersion: snapshot.version,
    chromeNamespaces,
    isChromeEntry: CHROME_CLAIM.test.bind(CHROME_CLAIM)
  };
}

export type Model = ReturnType<typeof buildModel>;
