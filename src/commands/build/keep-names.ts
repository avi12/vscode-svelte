import type { Plugin, ResolvedConfig, Rolldown } from "vite";

type Output = ResolvedConfig["build"]["rolldownOptions"]["output"];

function named(output: Rolldown.OutputOptions) {
  return {
    ...output,
    keepNames: output.keepNames ?? true
  };
}

function withNames(output: Output = {}) {
  return Array.isArray(output) ? output.map(named) : named(output);
}

/**
 * Has every class and function keep its `name`, which a minifier and the bundler rename: `error.name`, `new.target.name`
 * and a registry by class name then read the same as in `dev`. A project's own `output.keepNames` wins.
 */
export function keepNamesByDefault() {
  return {
    name: "vscode-svelte:keep-names-by-default",
    // Only here does one option hold what a project wrote as `rollupOptions` or as `rolldownOptions`
    configResolved({ build, worker }) {
      build.rolldownOptions.output = withNames(build.rolldownOptions.output);
      worker.rolldownOptions.output = withNames(worker.rolldownOptions.output);
    }
  } satisfies Plugin;
}
