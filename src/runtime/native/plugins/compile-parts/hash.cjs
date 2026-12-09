// @ts-check
// The SHA-256 of a text, which names a stub and tells whether a file changed
"use strict";
const { createHash } = require("node:crypto");

/**
 * @param {string | Uint8Array} contents
 * @returns {string} The digest in hex
 */
function sha256Hex(contents) {
  return createHash("sha256").update(contents).digest("hex");
}

module.exports = { sha256Hex };
