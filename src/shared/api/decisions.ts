import * as z from "zod";

import decisions from "./decisions.json" with { type: "json" };
import { decisionEntrySchema } from "./types.generated.ts";

/**
 * The one decision table: member path (`window.showSaveDialog`, or `Uri` at the top level) to its exposure rule,
 * read from `decisions.json`, which the generator reads too. A member absent here is `vscode` as is.
 */
export const DECISIONS = z.record(z.string(), decisionEntrySchema).parse(decisions);
