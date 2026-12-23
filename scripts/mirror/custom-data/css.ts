// `css.customData` of every CSS name of the standards that a VS Code this package supports does not know: one the
// newest one knows as that says it, another with a sentence of its own. For a name the running VS Code lists, its own
// data wins, so one file serves every version
import { cssSentence } from "./css-sentences.ts";
import { CssList, cssNames, isInUse } from "./standards.ts";
import { isKnownCss, newestCssEntry } from "./vscode-data.ts";

/** The sentence of each keyword, by property. */
type KeywordSentences = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** The keywords of a property: those VS Code lists, and those there is a sentence for. */
function valuesOf({ listed, sentences }: { listed: readonly { name: string }[]; sentences: Record<string, string> }) {
  const described = Object.entries(sentences).map(([name, description]) => ({
    name,
    description
  }));
  return [...Map.groupBy([...listed, ...described], ({ name }) => name).values()].map(same =>
    Object.assign({}, ...same)
  );
}

function entriesOf({ list, keywords }: { list: CssList; keywords: KeywordSentences }) {
  return cssNames(list).flatMap(({ name, compat, reference, syntax }) => {
    const known = newestCssEntry({
      list,
      name
    });
    const isMissing = !isKnownCss({
      list,
      name
    });
    const isWanted = isMissing && (known !== undefined || isInUse(compat));
    if (!isWanted) {
      return [];
    }

    const { description = "", references = [], values: listed = [], ...rest } = known ?? {};
    const values = valuesOf({
      listed,
      sentences: (list === CssList.PROPERTIES ? keywords[name] : undefined) ?? {}
    });
    return [
      {
        syntax,
        ...rest,
        name,
        description: description === "" ? cssSentence(name) : description,
        references: references.length > 0 ? references : [reference],
        ...(values.length > 0 ? { values } : {})
      }
    ];
  });
}

/** The names of each kind, in alphabetical order. */
export function missingCss(keywords: KeywordSentences) {
  return Object.fromEntries(
    Object.values(CssList).map(list => [
      list,
      entriesOf({
        list,
        keywords
      }).toSorted((entry, other) => entry.name.localeCompare(other.name, "en"))
    ])
  );
}
