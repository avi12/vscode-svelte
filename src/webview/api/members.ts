// Every member the generic api can address, indexed once from the generated tables
import { API_TABLES, Kind, TOP_LEVEL } from "#shared/api/api.ts";
import type { Member } from "#shared/api/api.ts";

import { denialOf } from "./denylist.ts";

/** A member of a namespace with the path a page names it by. */
export interface ApiMember {
  path: string;
  namespace: string;
  member: Member;
  /** The reason no allowance opens it, if any. */
  denial: string | undefined;
}

const CALLABLE_KINDS: readonly string[] = [Kind.FUNCTION, Kind.EVENT, Kind.VALUE];

/** The addressable members by path: the namespaces' functions, events and values; classes and types are not calls. */
export const MEMBERS: ReadonlyMap<string, ApiMember> = new Map(
  API_TABLES.filter(table => table.namespace !== TOP_LEVEL).flatMap(table =>
    table.members
      .filter(member => CALLABLE_KINDS.includes(member.kind))
      .map(member => {
        const path = `${table.namespace}.${member.name}`;
        return [
          path,
          {
            path,
            namespace: table.namespace,
            member,
            denial: denialOf({
              namespace: table.namespace,
              name: member.name
            })
          }
        ] as const;
      })
  )
);

/** The namespaces that have members. */
export const NAMESPACES: readonly string[] = [...new Set([...MEMBERS.values()].map(({ namespace }) => namespace))];
