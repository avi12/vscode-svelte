// The shared lint setup ships no types
declare module "lint-config/eslint/svelte" {
  import type { Linter } from "eslint";

  export function svelte(options: { ignores: string[] }): Linter.Config[];
}
