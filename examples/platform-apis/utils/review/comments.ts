import { commands, CommentMode, comments, Disposable, Range, Uri } from "vscode";
import type { CommentReply, CommentThread, Memento, TextDocument } from "vscode";
import { createGuard } from "vscode-svelte/guard";
import * as zod from "zod/mini";

import { isCheckFile } from "@/utils/checks/check-files.ts";
import { COMMAND, COMMENT_CONTROLLER } from "@/utils/ids.ts";

/** Where the note threads are kept, so a host swap and a window reload bring them back. */
const THREADS_KEY = "noteThreads";

const storedThreadSchema = zod.object({
  uri: zod.string(),
  line: zod.int(),
  notes: zod.array(zod.string())
});

type StoredThread = zod.infer<typeof storedThreadSchema>;

/** Guards what the workspace state holds: an earlier run stored it, so it is untyped data. */
const isStoredThreadList = createGuard(zod.array(storedThreadSchema));

function noteOf(body: string) {
  return {
    body,
    mode: CommentMode.Preview,
    author: {
      name: "You"
    }
  };
}

/** Review notes on the lines of check files, through the comments gutter. */
export function createNotes(state: Memento) {
  const controller = comments.createCommentController(COMMENT_CONTROLLER, "Check Notes");
  const threads = new Set<CommentThread>();
  controller.commentingRangeProvider = {
    provideCommentingRanges(document: TextDocument) {
      return isCheckFile(document) ? [new Range(0, 0, document.lineCount - 1, 0)] : [];
    }
  };

  function save() {
    const stored: StoredThread[] = Array.from(threads, ({ uri, range, comments: notes }) => ({
      uri: uri.toString(),
      line: range?.start.line ?? 0,
      notes: notes.map(({ body }) => (typeof body === "string" ? body : body.value))
    }));
    void state.update(THREADS_KEY, stored);
  }

  const kept: unknown = state.get(THREADS_KEY);
  for (const { uri, line, notes } of isStoredThreadList(kept) ? kept : []) {
    const range = new Range(line, 0, line, 0);
    threads.add(controller.createCommentThread(Uri.parse(uri), range, notes.map(noteOf)));
  }

  return Disposable.from(
    controller,
    commands.registerCommand(COMMAND.ADD_NOTE, ({ thread, text }: CommentReply) => {
      thread.comments = [...thread.comments, noteOf(text)];
      threads.add(thread);
      save();
    }),
    commands.registerCommand(COMMAND.DELETE_THREAD, (thread: CommentThread) => {
      threads.delete(thread);
      thread.dispose();
      save();
    })
  );
}
