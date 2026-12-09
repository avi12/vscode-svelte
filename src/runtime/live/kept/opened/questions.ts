// The kinds of questions, how two are told to be the same, and how an old answer maps onto what new code offers

import { membersOf } from "#runtime/live/kept/api-guards.ts";

/** What a message shows after its text: options, then buttons. */
const MESSAGE_EXTRAS = 1;
/** Not among what the new code offers. */
export const MISSING = Symbol("missing");

/**
 * What the user tells an offered thing by.
 * @param item - An item, button or string
 */
function nameOf(item: unknown) {
  return typeof item === "string" ? item : (membersOf(item)["label"] ?? membersOf(item)["title"]);
}

function fieldsOf({ value, keys }: { value: unknown; keys: readonly string[] }) {
  const members = membersOf(value);
  return keys.map(key => members[key]);
}

/** The buttons among a message's arguments. */
export function buttonsOf(args: unknown[]) {
  const rest = args.slice(MESSAGE_EXTRAS);
  const [options] = rest;
  const isOptions = typeof options === "object" && options !== null && !("title" in options);
  return isOptions ? rest.slice(1) : rest;
}

interface Kind {
  /** Which argument cancels it; without one it cannot be closed */
  tokenAt?: number;
  /** What makes two questions the same */
  tell: (args: unknown[]) => unknown[];
  /** What an answer is one of */
  offered?: (args: unknown[]) => unknown;
}

export const MESSAGE: Kind = {
  tell: args => [args[0], buttonsOf(args).map(nameOf)],
  offered: buttonsOf
};

export const KINDS: Readonly<Record<string, Kind>> = {
  showQuickPick: {
    tokenAt: 2,
    tell: ([, options]) =>
      fieldsOf({
        value: options,
        keys: ["title", "placeHolder", "canPickMany"]
      }),
    offered: ([items]) => items
  },
  showInputBox: {
    tokenAt: 1,
    tell: ([options]) =>
      fieldsOf({
        value: options,
        keys: ["title", "prompt", "placeHolder", "password"]
      })
  },
  showInformationMessage: MESSAGE,
  showWarningMessage: MESSAGE,
  showErrorMessage: MESSAGE,
  showOpenDialog: {
    tell: ([options]) =>
      fieldsOf({
        value: options,
        keys: ["title", "openLabel"]
      })
  },
  showSaveDialog: {
    tell: ([options]) =>
      fieldsOf({
        value: options,
        keys: ["title", "saveLabel"]
      })
  },
  showWorkspaceFolderPick: {
    tell: ([options]) =>
      fieldsOf({
        value: options,
        keys: ["placeHolder"]
      })
  }
};

function offeredAs({ answer, offered }: { answer: unknown; offered: unknown[] }) {
  const found = offered.find(item => nameOf(item) === nameOf(answer));
  return found === undefined ? MISSING : found;
}

/** The answer as the new code offers it, so that it can compare by identity. */
export function matched({ answer, offered }: { answer: unknown; offered: unknown }) {
  const isAsItIs = !Array.isArray(offered) || answer === undefined;
  if (isAsItIs) {
    return answer;
  }

  if (!Array.isArray(answer)) {
    return offeredAs({
      answer,
      offered
    });
  }

  const all = answer.map(one =>
    offeredAs({
      answer: one,
      offered
    })
  );
  return all.includes(MISSING) ? MISSING : all;
}

/** The kind of question the function of this name asks. */
export function kindNamed(name: string) {
  const kind = KINDS[name];
  if (!kind) {
    throw new TypeError(`${name} asks no question`);
  }

  return kind;
}
