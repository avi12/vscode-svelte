import * as z from "zod/mini";

// The shapes the host answers, checked once where a page reads them
import { createGuard } from "#lib/zod-guard.ts";

export const isString = createGuard(z.string());
export const isThemeChange = createGuard(z.object({ kind: z.number() }));
export const isWindowState = createGuard(z.object({ focused: z.boolean() }));
