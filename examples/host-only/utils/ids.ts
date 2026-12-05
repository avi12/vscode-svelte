// The identifiers package.json contributes, which the host modules name through these constants only

/** The commands of `contributes.commands`. */
export const COMMAND = {
  NEXT_TODO: "hostOnly.nextTodo"
} as const;

/** The view container of `contributes.viewsContainers`, in the activity bar. */
export const VIEW_CONTAINER = "hostOnly";

/** The views of `contributes.views`. */
export const VIEW = {
  TODOS: "hostOnly.todos"
} as const;

/** The theme colors of `contributes.colors`. */
export const COLOR = {
  TODO_FOREGROUND: "hostOnly.todoForeground"
} as const;

/** The status bar item showing the active editor's TODO count. */
export const TODO_COUNT_ITEM = "hostOnly.todoCount";
