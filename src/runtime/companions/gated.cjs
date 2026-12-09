// @ts-check
// The contributions VS Code reads only off an extension whose proposed API it enables. The installed manifest holds them
// for a window started with the extension's id, and a built-in carrier companion holds them for one started without
"use strict";

/** What the Rust side's `GATED_CONTRIBUTIONS` names. */
const GATED_CONTRIBUTIONS = ["chatSessions", "languageModelChatProviders"];

/** @param {unknown} contributes @returns {boolean} Whether any gated contribution is declared */
function declaresGated(contributes) {
  const declared = Object(contributes);
  return GATED_CONTRIBUTIONS.some(name => Array.isArray(declared[name]) && declared[name].length > 0);
}

module.exports = { declaresGated };
