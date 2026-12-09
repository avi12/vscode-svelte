// One comment thread of the editor's own, shown from plain state: where it sits, its header and its comments, with the
// buttons of its title and reply box as typed handlers. It runs in the extension host
import { commands, CommentMode, comments, CommentThreadCollapsibleState } from "vscode";
import type { Comment, CommentThread, Range, Uri } from "vscode";

import { markdownTooltip } from "#native/common/markdown.ts";
import type { MarkdownTooltip } from "#native/common/markdown.ts";

/** One comment of the thread. */
export interface ThreadComment extends MarkdownTooltip {
  author: string;
  /** What shows beside the author's name. */
  label?: string;
  /** The `comment` key of the `comments/comment/title` menu's `when` clauses. */
  contextValue?: string;
}

/** Everything the thread shows. */
export interface ThreadState {
  uri: Uri;
  /** The lines the thread opens below. */
  range: Range;
  /** The thread's header. */
  label: string;
  comments: readonly ThreadComment[];
  /** The `commentThread` key of the menus' `when` clauses, which decides which buttons show. */
  contextValue?: string;
  /** Whether a reply box shows; true unless `false`. */
  canReply?: boolean;
}

/** What the view is made with. */
export interface ThreadViewOptions {
  /** The comment controller's id, the `commentController` key of the menus' `when` clauses. */
  id: string;
  /** The controller's name in the Comments panel. */
  title: string;
  /** The reply box's prompt and placeholder. */
  input?: {
    prompt?: string;
    placeHolder?: string;
  };
  /** The handlers of the commands this view registers for the thread's or a comment's title, by command id. */
  actions?: Readonly<Record<string, () => unknown>>;
  /** The handlers of the reply box's buttons (`comments/commentThread/context`), by command id. */
  replies?: Readonly<Record<string, (text: string) => unknown>>;
}

function textOf(reply: unknown) {
  const isReply = typeof reply === "object" && reply !== null && "text" in reply;
  return isReply && typeof reply.text === "string" ? reply.text.trim() : "";
}

function toComment({ author, label, contextValue, markdown, commands: trusted }: ThreadComment) {
  return {
    author: {
      name: author
    },
    body: markdownTooltip({
      markdown,
      ...(trusted === undefined ? {} : { commands: trusted })
    }),
    mode: CommentMode.Preview,
    ...(label === undefined ? {} : { label }),
    ...(contextValue === undefined ? {} : { contextValue })
  } satisfies Comment;
}

/**
 * A thread that follows state: `show` creates it, moves it when its place changes and rewrites only what differs, and
 * `hide` removes it. Under `dev`, disposing the view in a hot swap leaves the thread, with a draft reply, for the new
 * code's `show` at the same place, and the controller is not made twice.
 */
export function createThreadView({ id, title, input, actions = {}, replies = {} }: ThreadViewOptions) {
  const controller = comments.createCommentController(id, title);
  if (input !== undefined) {
    controller.options = input;
  }

  const registrations = [
    ...Object.entries(actions).map(([command, run]) => commands.registerCommand(command, () => run())),
    ...Object.entries(replies).map(([command, run]) =>
      commands.registerCommand(command, (reply: unknown) => {
        const text = textOf(reply);
        return text === "" ? undefined : run(text);
      })
    )
  ];
  let thread: CommentThread | undefined;
  let place: string | undefined;
  /** The comments on screen, by what they were made from. */
  let shown = new Map<string, Comment>();
  let written: string | undefined;

  function hide() {
    thread?.dispose();
    thread = undefined;
    place = undefined;
    written = undefined;
    shown = new Map();
  }

  function threadAt({ uri, range }: Pick<ThreadState, "uri" | "range">) {
    const next = JSON.stringify([uri.toString(), range]);
    const isInPlace = thread !== undefined && place === next;
    if (isInPlace && thread !== undefined) {
      return thread;
    }

    hide();
    thread = controller.createCommentThread(uri, range, []);
    thread.collapsibleState = CommentThreadCollapsibleState.Expanded;
    place = next;
    return thread;
  }

  function show({ uri, range, label, comments: views, contextValue, canReply = true }: ThreadState) {
    const target = threadAt({
      uri,
      range
    });
    // Assigned only when they differ: each assignment redraws the thread
    if (target.label !== label) {
      target.label = label;
    }

    const context = contextValue ?? "";
    if (target.contextValue !== context) {
      target.contextValue = context;
    }

    if (target.canReply !== canReply) {
      target.canReply = canReply;
    }

    const keys = views.map((view, index) => JSON.stringify([index, view]));
    const next = JSON.stringify(keys);
    if (next === written) {
      return;
    }

    // An unchanged comment stays the same object, so VS Code does not draw it again
    shown = new Map(views.map((view, index) => [keys[index] ?? "", shown.get(keys[index] ?? "") ?? toComment(view)]));
    target.comments = [...shown.values()];
    written = next;
  }

  return {
    show,
    hide,
    dispose() {
      hide();
      for (const registration of registrations) {
        registration.dispose();
      }
      controller.dispose();
    }
  };
}

/** What {@link createThreadView} makes. */
export type ThreadView = ReturnType<typeof createThreadView>;
