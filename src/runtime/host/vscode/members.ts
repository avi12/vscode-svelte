import { API_TABLES, Kind, TOP_LEVEL } from "#shared/api/api.ts";
import type { Member } from "#shared/api/api.ts";

const CALLABLE: readonly string[] = [Kind.FUNCTION, Kind.EVENT];

/** The members of each namespace of `vscode` by name, from the generated tables: the one list of what is what. */
function indexTables() {
  const index = new Map<string, Map<string, Member>>();
  for (const table of API_TABLES) {
    const members = index.get(table.namespace) ?? new Map<string, Member>();
    for (const member of table.members) {
      members.set(member.name, member);
    }

    index.set(table.namespace, members);
  }

  return index;
}

let members: Map<string, Map<string, Member>> | undefined;

/** Built when first asked, and once. */
function membersByNamespace() {
  members ??= indexTables();
  return members;
}

/** Whether `name` is a namespace of `vscode` (`window`) rather than a class, an enum or a type of its top level. */
export function isNamespaceName(name: string) {
  return name !== TOP_LEVEL && membersByNamespace().has(name);
}

/** The table row of `namespace.name`, if the API declares it. */
export function memberOf({ namespace, name }: { namespace: string; name: string }) {
  return membersByNamespace().get(namespace)?.get(name);
}

/** Whether a member is called to get something back that may need releasing. */
export function isCallable(member: Member) {
  return CALLABLE.includes(member.kind);
}
