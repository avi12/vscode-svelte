import { resolveDocLinks } from "./resolve.ts";
import type { DocLink, DocSubject } from "./resolve.ts";

interface DataValue {
  name: string;
  description?: string | undefined;
  references?:
    | readonly {
        name: string;
        url: string;
      }[]
    | undefined;
}

interface DataProperty extends DataValue {
  values?: readonly DataValue[] | undefined;
}

function referencesOf({ subject, links }: { subject: DocSubject; links: (subject: DocSubject) => readonly DocLink[] }) {
  const found = links(subject).map(({ label, url }) => ({
    name: label,
    url
  }));
  return found.length === 0 ? {} : { references: found };
}

/**
 * Adds `references` to every property and value of VS Code CSS custom data (`css.customData`), from the same
 * resolver the symbol docs use, so the CSS hover's links, the docs footer and the completion rows never disagree. A
 * value quoted in the data (`"Segoe UI"`) is looked up unquoted. Use it where the data file is generated.
 *
 * @example
 *   const data = { version: 1.1, properties: [{ name: "cursor", values: [{ name: "move" }] }] };
 *   withDocReferences({ data }); // cursor and cursor: move now carry their MDN link
 *   withDocReferences({ data, links: ({ name }) => [{ label: "Own", url: `https://example.com/${name}` }] });
 * @param options.data - Custom data with a `properties` list.
 * @param options.links - What links a symbol; by default the MDN page or verified anchor alone.
 * @returns A copy of the data with `references` on each property and value that has a link.
 */
export function withDocReferences<Property extends DataProperty, Data extends { properties: readonly Property[] }>({
  data,
  links = subject => resolveDocLinks({ subject })
}: {
  data: Data;
  links?: (subject: DocSubject) => readonly DocLink[];
}) {
  return {
    ...data,
    properties: data.properties.map(property => ({
      ...property,
      ...referencesOf({
        subject: {
          domain: "css",
          name: property.name
        },
        links
      }),
      ...(property.values === undefined
        ? {}
        : {
            values: property.values.map(value => ({
              ...value,
              ...referencesOf({
                subject: {
                  domain: "css",
                  name: value.name.replace(/^"(.*)"$/u, "$1"),
                  parent: property.name
                },
                links
              })
            }))
          })
    }))
  };
}
