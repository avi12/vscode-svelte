import defaults from "./defaults.json" with { type: "json" };

/** The tests' entry when `--tests` names none: a module that exports `run()`. `vscode-dev plan test` reads the same file. */
export const DEFAULT_TESTS_FILE = defaults.testsFile;
