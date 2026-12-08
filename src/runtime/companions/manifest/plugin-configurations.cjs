// @ts-check
// Under dev, TypeScript server plugins sit behind one proxy plugin, which tsserver knows by its own name only. What
// the extension configures one of them with goes to the proxy, which hands each its own
"use strict";

/**
 * The proxy's name to tsserver, and the plugins behind it, as the last plan has them.
 * @typedef {{ name: string, plugins: string[] }} TypeScriptProxy
 */

/** @type {TypeScriptProxy | undefined} */
let proxy;

/** @param {TypeScriptProxy} [next] */
function noteTypeScriptProxy(next) {
  proxy = next;
}

/**
 * The arguments of `configurePlugin` that reach the plugin `name`. The proxy has one configuration, so it holds that
 * of every plugin behind it, by name.
 * @param {object} parts
 * @param {Record<string, unknown>} parts.configurations  What was sent before, which this adds to
 * @param {string} parts.name
 * @param {unknown} parts.configuration
 * @returns {[string, unknown]}
 */
function addressed({ configurations, name, configuration }) {
  if (!proxy?.plugins.includes(name)) {
    return [name, configuration];
  }

  configurations[name] = configuration;
  return [proxy.name, { ...configurations }];
}

module.exports = {
  noteTypeScriptProxy,
  addressed
};
