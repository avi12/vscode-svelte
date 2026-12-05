import { OUTSIDE_LIBRARY, SUPERSEDED_BY_STANDARD, Tier } from "./map/vscode/kinds.ts";
import type { Row } from "./map/vscode/kinds.ts";
import { EXCLUSIONS } from "./map/web/areas.ts";
import { CHROME_AREAS } from "./map/web/chrome.ts";
// Everything that makes the mapping wrong: gaps, stale names, false claims and a broken precedence
import { claimsOf } from "./model.ts";
import { AREAS } from "./model.ts";
import type { Model } from "./model.ts";

function words(list = "") {
  return list.split(" ").filter(Boolean);
}

function coverageProblems({ members, rows }: Model) {
  const ids = new Set(members.map(member => member.id));
  const mapped = new Set<string>();
  const problems = rows.flatMap(({ id }) => {
    const isRepeated = mapped.has(id);
    mapped.add(id);
    return [
      ...(isRepeated ? [`${id} has more than one row`] : []),
      ...(ids.has(id) ? [] : [`${id} has a row but is not in the installed types`])
    ];
  });
  return [...problems, ...[...ids].filter(id => !mapped.has(id)).map(id => `${id} has no row`)];
}

function chromeReferenceExists({ reference, model }: { reference: string; model: Model }) {
  return model.chromeNamespaces.some(
    ({ namespace, members }) =>
      reference.startsWith(`${namespace}.`) && members.includes(reference.slice(namespace.length + 1))
  );
}

interface TierCheck {
  id: string;
  row: Row;
  model: Model;
}

/** What a row claims that `src/web` implements, apart from the page bridge. */
function implementationsOf(row: Row) {
  return claimsOf(row).filter(claim => !claim.startsWith("window."));
}

function asIsTierProblems({ id, row }: TierCheck) {
  const { api = "" } = row;
  return [
    ...(api === "" ? [] : [`${id} is as is, yet names ${api}`]),
    ...(implementationsOf(row).length === 0 ? [] : [`${id} is as is, yet src/web implements it`])
  ];
}

function webTierProblems({ id, row, model }: TierCheck) {
  const { api = "", why } = row;
  const implementations = implementationsOf(row);
  const isKnown = OUTSIDE_LIBRARY.has(api) || model.globals.isInLibrary(api);
  const isChromeOnly = implementations.length > 0 && implementations.every(claim => model.isChromeEntry(claim));
  return [
    ...(isKnown ? [] : [`${id} names ${api}, which is not a web standard name`]),
    ...(isChromeOnly && why === undefined ? [`${id} is a web row implemented only in chrome.*, without why`] : [])
  ];
}

function chromeTierProblems({ id, row, model }: TierCheck) {
  const { api = "", why } = row;
  const superseded = SUPERSEDED_BY_STANDARD.find(({ chrome }) => api.startsWith(`${chrome}.`));
  const isKnown = chromeReferenceExists({
    reference: api,
    model
  });
  const isStandardImplemented = implementationsOf(row).some(claim => !model.isChromeEntry(claim));
  return [
    ...(isKnown ? [] : [`${id} names chrome.${api}, which @types/chrome does not declare`]),
    ...(why ? [] : [`${id} chooses chrome.* without saying why no web standard fits`]),
    ...(superseded ? [`${id} chooses chrome.${superseded.chrome}, which ${superseded.standard} covers`] : []),
    ...(isStandardImplemented ? [`${id} chooses chrome.*, yet src/web implements it under a standard name`] : [])
  ];
}

/** The order is web standard, `chrome.*`, as is: what a row names and claims has to agree with its tier. */
function tierProblems(check: TierCheck) {
  switch (check.row.tier) {
    case Tier.AS_IS:
      return asIsTierProblems(check);
    case Tier.WEB:
      return webTierProblems(check);
    default:
      return chromeTierProblems(check);
  }
}

function claimProblems(model: Model) {
  const claimed = [
    ...model.rows.map(({ id, row }) => ({
      owner: id,
      claims: claimsOf(row)
    })),
    ...AREAS.map(area => ({
      owner: area.title,
      claims: claimsOf(area)
    }))
  ];
  return claimed.flatMap(({ owner, claims }) =>
    claims.filter(claim => !model.isExported(claim)).map(claim => `${owner} claims ${claim}, which is not exported`)
  );
}

function webProblems({ classified, rows }: Model) {
  const ids = new Set(rows.map(({ id }) => id));
  const unclassified = classified.flatMap(({ name, exclusion, areas }) =>
    exclusion || areas.length === 1 ? [] : [`web global ${name} is in ${areas.length} areas and no exclusion`]
  );
  const staleRules = EXCLUSIONS.filter(rule => !classified.some(({ exclusion }) => exclusion === rule)).map(
    rule => `exclusion "${rule.reason}" matches nothing`
  );
  const staleAreas = AREAS.filter(area => !classified.some(({ areas }) => areas.includes(area))).map(
    area => `area "${area.title}" matches nothing`
  );
  const referring = [
    ...AREAS.map(({ title, members }) => ({
      owner: title,
      members
    })),
    ...Object.entries(CHROME_AREAS).map(([namespace, { members }]) => ({
      owner: `chrome.${namespace}`,
      members
    }))
  ];
  const unknown = referring.flatMap(({ owner, members }) =>
    words(members)
      .filter(id => !ids.has(id))
      .map(id => `${owner} refers to ${id}, which has no row`)
  );
  return [...unclassified, ...staleRules, ...staleAreas, ...unknown];
}

function chromeProblems({ chromeNamespaces }: Model) {
  const declared = new Set(chromeNamespaces.map(({ namespace }) => namespace));
  return [
    ...chromeNamespaces.filter(({ area }) => !area).map(({ namespace }) => `chrome.${namespace} has no row`),
    ...Object.keys(CHROME_AREAS)
      .filter(namespace => !declared.has(namespace))
      .map(namespace => `chrome.${namespace} has a row but is not in the snapshot`)
  ];
}

export function problemsOf(model: Model) {
  return [
    ...coverageProblems(model),
    ...model.rows.flatMap(({ id, row }) =>
      tierProblems({
        id,
        row,
        model
      })
    ),
    ...claimProblems(model),
    ...webProblems(model),
    ...chromeProblems(model)
  ];
}
