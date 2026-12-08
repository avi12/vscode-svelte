// @ts-check
// The files VS Code shows as icons, which it caches by their URL
"use strict";

const IMAGE_FILE = /\.(?:svg|png|jpe?g|gif|webp|bmp)$/iu;

/** @param {string} file */
function isImageFile(file) {
  return IMAGE_FILE.test(file);
}

module.exports = { isImageFile };
