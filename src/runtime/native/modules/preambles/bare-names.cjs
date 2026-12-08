// @ts-check
// Whether a module's code means a global by its bare name, so a constant of the module may stand in for it
"use strict";

/**
 * Whether the module uses the name, not as a property of something, and binds none of its own, which a second constant
 * would make a syntax error. A false positive of the latter only leaves that module on the host's own.
 * @param {{ code: string, name: string }} parts
 */
function usesBareName({ code, name }) {
  const bare = `(?<![\\w$.])${name}(?![\\w$])`;
  const declarations = [
    // `import { name as other }` binds only `other`
    `\\bimport\\s[^;'"]*${bare}(?!\\s+as\\s)[^;'"]*\\sfrom\\b`,
    `\\b(?:const|let|var|class|function)(?:\\s*\\*\\s*|\\s+)${name}(?![\\w$])`,
    `\\b(?:const|let|var)\\s*[{[][^=;]*${bare}[^=;]*[}\\]]\\s*=`,
    `,\\s*${name}\\s*=(?![=>])`
  ];
  return new RegExp(bare, "u").test(code) && !declarations.some(declaration => new RegExp(declaration, "u").test(code));
}

module.exports = { usesBareName };
