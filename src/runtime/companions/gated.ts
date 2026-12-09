// The contributions VS Code reads only off an extension whose proposed API it enables. The installed manifest holds them
// for a window started with the extension's id, and a built-in carrier companion holds them for one started without

/** What the Rust side's `GATED_CONTRIBUTIONS` names. */
const GATED_CONTRIBUTIONS = ["chatSessions", "languageModelChatProviders"];

/** Whether a manifest contributes anything that VS Code allows only with an API proposal. */
export function declaresGated(contributes: unknown) {
  const declared = Object(contributes);
  return GATED_CONTRIBUTIONS.some(name => Array.isArray(declared[name]) && declared[name].length > 0);
}
