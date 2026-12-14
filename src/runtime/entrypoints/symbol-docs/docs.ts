// The one source of documentation of a symbol: what is listed, what a resolver computes, and the markdown both the
// hover and the completion row show, so the two never differ
import type {
  SymbolContext,
  SymbolDoc,
  SymbolDocResolver,
  SymbolPropType,
  SymbolQuery,
  SymbolTypeResolver,
  SymbolValueDoc
} from "#entrypoint/registrations/symbol-docs.ts";
import { keywordPicture } from "#runtime/shared/css-drawings/keyword.ts";
import { resolveDocLinks } from "#runtime/shared/doc-links/resolve.generated.ts";
import type { DocSubject } from "#runtime/shared/doc-links/resolve.generated.ts";
import { svgDataUri } from "#runtime/shared/svg-data-uri.ts";

import { symbolAt, SymbolKind } from "./locate.generated.ts";

const DEFAULT_DOC_LINK_LABEL = "Documentation";
const LINK_SEPARATOR = " | ";
const SEPARATOR = "\n\n---\n\n";
const FENCE = "```";

function keyOf({ kind, parent, name }: SymbolQuery) {
  return `${kind}\u0000${parent ?? ""}\u0000${name}`;
}

function codeSpan(text: string) {
  return text.includes("`") ? `\`\` ${text} \`\`` : `\`${text}\``;
}

function valueLine({ name, description, expands }: SymbolValueDoc) {
  const meaning = [description, expands === undefined ? undefined : `expands to ${expands}`]
    .filter(part => part !== undefined)
    .join(" - ");
  return `- ${codeSpan(name)}${meaning === "" ? "" : ` - ${meaning}`}`;
}

/** The drawing of a CSS value whose property has pictures, as an image the markdown shows: before the description. */
function pictureOf({ kind, parent, name, description }: SymbolDoc) {
  const isValueOfProperty = kind === SymbolKind.CSS_VALUE && parent !== undefined;
  const svg = isValueOfProperty
    ? keywordPicture({
        property: parent,
        value: name
      })
    : undefined;
  // A description that carries its own picture is left as written
  const isDrawn = svg !== undefined && !description.includes("![");
  if (!isDrawn) {
    return [];
  }

  return [`![${name}](${svgDataUri(svg)})`];
}

/** The popup of a symbol without its link: the signature, the description, the values, what it expands to, an example. */
function symbolDocBody(doc: SymbolDoc) {
  const signature = doc.syntax === undefined ? doc.name : `${doc.name}: ${doc.syntax}`;
  const parts = [`**${codeSpan(doc.title ?? signature)}**`, ...pictureOf(doc), doc.description];
  if (doc.expands !== undefined) {
    parts.push(`Expands to: ${codeSpan(doc.expands)}`);
  }

  if (doc.values !== undefined && doc.values.length > 0) {
    parts.push(`Values:\n\n${doc.values.map(valueLine).join("\n")}`);
  }

  if (doc.example !== undefined) {
    parts.push(`Example:\n\n${FENCE}\n${doc.example}\n${FENCE}`);
  }

  return parts.filter(part => part !== "").join("\n\n");
}

/** What a CSS doc is as a documentation subject, so its MDN page can be found; other kinds have none. */
function cssSubject({ kind, name, parent }: SymbolDoc) {
  if (kind === SymbolKind.CSS_PROPERTY) {
    return {
      domain: "css",
      name
    } satisfies DocSubject;
  }

  const isValueOfProperty = kind === SymbolKind.CSS_VALUE && parent !== undefined;
  return isValueOfProperty
    ? ({
        domain: "css",
        name,
        parent
      } satisfies DocSubject)
    : undefined;
}

/** The links of one doc: the MDN page of a standard CSS symbol first, then the doc's own page. */
function linksOf(doc: SymbolDoc) {
  const { url, label = DEFAULT_DOC_LINK_LABEL } = doc;
  const own =
    url === undefined
      ? []
      : [
          {
            url,
            label
          }
        ];
  const subject = cssSubject(doc);
  return subject === undefined
    ? own
    : resolveDocLinks({
        subject,
        vendors: own
      });
}

/** The links of the docs in one footer row, each URL once, as `[label](url) | [label](url)`. */
function footerOf(docs: readonly SymbolDoc[]) {
  const links = new Map<string, string>();
  for (const { url, label } of docs.flatMap(linksOf)) {
    if (!links.has(url)) {
      links.set(url, label);
    }
  }

  return [...links].map(([url, label]) => `[${label}](${url})`).join(LINK_SEPARATOR);
}

/**
 * The popup of one or several docs of a symbol as markdown: each one's signature, description, values and example,
 * and the links of all of them in one footer row, each URL once.
 */
export function symbolDocsMarkdown(docs: readonly SymbolDoc[]) {
  const footer = footerOf(docs);
  return [docs.map(symbolDocBody).join(SEPARATOR), footer].filter(part => part !== "").join("\n\n");
}

function valueDoc({ context, named, parent }: { context: SymbolContext; named: SymbolValueDoc; parent: SymbolDoc }) {
  return {
    kind: context.kind,
    name: context.name,
    parent: parent.name,
    title: `${parent.name}: ${named.name}`,
    // No sentence is better than one that says nothing: the picture, the property's page and the links stay
    description: named.description ?? "",
    ...(named.expands === undefined ? {} : { expands: named.expands }),
    ...(named.url === undefined ? {} : { url: named.url }),
    ...(named.label === undefined ? {} : { label: named.label })
  } satisfies SymbolDoc;
}

/** The documentation of the listed symbols and the resolvers' answers, by kind and name. */
export function createSymbolDocs({
  symbols = [],
  resolvers = [],
  propType,
  typeResolvers = []
}: {
  symbols?: readonly SymbolDoc[] | undefined;
  resolvers?: readonly SymbolDocResolver[] | undefined;
  propType?: SymbolPropType | undefined;
  typeResolvers?: readonly SymbolTypeResolver[] | undefined;
}) {
  const listed = new Map(symbols.map(doc => [keyOf(doc), doc]));

  /** The docs of the declared type of the prop an attribute sets, for a prop nothing else documents. */
  function typeDocOf(context: SymbolContext) {
    const typeName = context.kind === SymbolKind.MARKUP_ATTRIBUTE ? propType?.(context) : undefined;
    return typeName === undefined
      ? undefined
      : typeResolvers
          .map(resolve =>
            resolve({
              typeName,
              context
            })
          )
          .find(Boolean);
  }

  function find({ kind, name, parent, owner, source }: SymbolQuery) {
    const context: SymbolContext = {
      kind,
      name,
      start: 0,
      end: 0,
      ...(parent === undefined ? {} : { parent }),
      ...(owner === undefined ? {} : { owner }),
      ...(source === undefined ? {} : { source })
    };
    return (
      listed.get(
        keyOf({
          kind,
          name,
          parent: parent ?? owner
        })
      ) ??
      listed.get(
        keyOf({
          kind,
          name
        })
      ) ??
      resolvers.map(resolve => resolve(context)).find(Boolean) ??
      typeDocOf(context)
    );
  }

  function parentOf(context: SymbolContext) {
    const isValue = context.kind === SymbolKind.CSS_VALUE || context.kind === SymbolKind.MARKUP_ATTRIBUTE_VALUE;
    return !isValue || context.parent === undefined
      ? undefined
      : find({
          kind: context.kind === SymbolKind.CSS_VALUE ? SymbolKind.CSS_PROPERTY : SymbolKind.MARKUP_ATTRIBUTE,
          name: context.parent,
          parent: context.owner
        });
  }

  /** The doc of the symbol itself: for a value that is not listed, what its property or attribute says of it. */
  function docFor(context: SymbolContext) {
    const own = find(context);
    const parent = parentOf(context);
    const named = parent?.values?.find(({ name }) => name === context.name);
    return (
      own ??
      (parent === undefined || named === undefined
        ? undefined
        : valueDoc({
            context,
            named,
            parent
          }))
    );
  }

  /** The docs of a symbol, and for a value those of the property or attribute it is a value of. */
  function chain(context: SymbolContext) {
    return [docFor(context), parentOf(context)].filter(doc => doc !== undefined);
  }

  return {
    find,
    docFor,
    chain,
    symbolAt,
    list({ kind, parent }: { kind: SymbolKind; parent?: string }) {
      const listed = symbols.filter(doc => doc.kind === kind && (parent === undefined || doc.parent === parent));
      const place = {
        kind,
        start: 0,
        end: 0,
        ...(parent === undefined ? {} : { parent })
      };
      // The values a property or attribute declares are its values' symbols too, as the hover already reads them
      const declared = (
        parentOf({
          ...place,
          name: ""
        })?.values ?? []
      )
        .filter(({ name }) => !listed.some(doc => doc.name === name))
        .map(({ name }) =>
          docFor({
            ...place,
            name
          })
        )
        .filter(doc => doc !== undefined);
      return [...listed, ...declared];
    },
    hover({ text, path, offset }: { text: string; path?: string | undefined; offset: number }) {
      const context = symbolAt({
        text,
        path,
        offset
      });
      const placed =
        context === null
          ? null
          : {
              ...context,
              source: {
                text,
                path
              }
            };
      const docs = placed === null ? [] : chain(placed);
      return context === null || docs.length === 0
        ? null
        : {
            start: context.start,
            end: context.end,
            markdown: symbolDocsMarkdown(docs)
          };
    },
    markdownOfDoc: (doc: SymbolDoc) => symbolDocsMarkdown([doc]),
    markdownFor(query: SymbolQuery) {
      const doc = find(query);
      return doc === undefined ? undefined : symbolDocsMarkdown([doc]);
    }
  };
}

/** What `createSymbolDocs` makes. */
export type SymbolDocsEngine = ReturnType<typeof createSymbolDocs>;
