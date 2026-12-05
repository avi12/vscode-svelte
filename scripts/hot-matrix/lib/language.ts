// A display language other than English for the matrix's VS Code alone: a language pack of no translations, so every
// string stays English while `env.language` is not. Written into the throwaway user data, where VS Code looks it up
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export const DISPLAY_LANGUAGE = "de";

export async function prepareLanguage(userData: string) {
  await mkdir(userData, { recursive: true });
  const translations = path.join(userData, "matrix-language.i18n.json");
  await writeFile(
    translations,
    JSON.stringify({
      contents: {}
    })
  );
  const pack = {
    hash: "matrix",
    label: DISPLAY_LANGUAGE,
    extensions: [],
    translations: {
      vscode: translations
    }
  };
  await writeFile(path.join(userData, "languagepacks.json"), JSON.stringify({ [DISPLAY_LANGUAGE]: pack }));
}
