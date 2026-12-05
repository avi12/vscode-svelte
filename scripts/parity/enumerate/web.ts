// Every global of TypeScript's `lib.dom` and `lib.webworker`: runtime interfaces, namespaces, global functions and
// variables. Interfaces with no global of their name (dictionaries, mixins) do not exist at runtime and are left out
import { readFileSync } from "node:fs";

import typescript from "typescript";

export const TYPESCRIPT_VERSION = typescript.version;
const LIBRARIES = ["dom", "webworker"] as const;
/** `onclick` and the like: the handler properties of events the event's own interface already stands for. */
const HANDLER_PROPERTY = /^on[a-z]+$/;

function sourceOf(library: string) {
  const url = new URL(`lib.${library}.d.ts`, import.meta.resolve("typescript"));
  return typescript.createSourceFile(library, readFileSync(url, "utf8"), typescript.ScriptTarget.ESNext, true);
}

/** What the libraries declare, by kind. */
interface Declared {
  variables: Map<string, string>;
  members: Map<string, Set<string>>;
  parents: Map<string, Set<string>>;
  callables: Set<string>;
}

function collectInterface({ statement, declared }: { statement: typescript.InterfaceDeclaration; declared: Declared }) {
  const { members, parents } = declared;
  const name = statement.name.text;
  const own = members.get(name) ?? new Set<string>();
  for (const member of statement.members) {
    own.add(member.name?.getText() ?? "");
  }

  members.set(name, own);
  const heritage = statement.heritageClauses?.flatMap(clause => clause.types.map(type => type.expression.getText()));
  parents.set(name, new Set([...(parents.get(name) ?? []), ...(heritage ?? [])]));
}

/** Records what one top-level statement of a library declares. */
function collect({ statement, declared }: { statement: typescript.Statement; declared: Declared }) {
  const { variables, callables } = declared;
  if (typescript.isVariableStatement(statement)) {
    for (const { name, type } of statement.declarationList.declarations) {
      variables.set(name.getText(), type?.getText() ?? "");
    }
  } else if (typescript.isFunctionDeclaration(statement) && statement.name) {
    callables.add(statement.name.text);
  } else if (typescript.isModuleDeclaration(statement)) {
    callables.add(statement.name.getText());
  } else if (typescript.isInterfaceDeclaration(statement)) {
    collectInterface({
      statement,
      declared
    });
  }
}

/** The global names, and the members of each interface for checking what a row names. */
export function webGlobals() {
  const variables = new Map<string, string>();
  const members = new Map<string, Set<string>>();
  const parents = new Map<string, Set<string>>();
  const callables = new Set<string>();

  const declared = {
    variables,
    members,
    parents,
    callables
  };
  for (const statement of LIBRARIES.flatMap(library => [...sourceOf(library).statements])) {
    collect({
      statement,
      declared
    });
  }

  const names = new Set([...[...variables.keys()].filter(name => !HANDLER_PROPERTY.test(name)), ...callables]);

  function hasMember({ owner, member }: { owner: string; member: string }) {
    const owners = new Set([owner]);
    for (const type of owners) {
      for (const parent of parents.get(type) ?? []) {
        owners.add(parent);
      }
    }

    return [...owners].some(type => members.get(type)?.has(member));
  }

  /** Whether `reference`, a global or `Interface.member`, exists. */
  function isInLibrary(reference: string) {
    const [owner = "", member, ...rest] = reference.split(".");
    if (member === undefined) {
      return names.has(owner);
    }

    const type = members.has(owner) ? owner : (variables.get(owner) ?? "");
    return (
      rest.length === 0 &&
      (callables.has(owner) ||
        hasMember({
          owner: type,
          member
        }))
    );
  }

  return {
    names: [...names].sort(),
    isInLibrary
  };
}
