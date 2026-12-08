// What the caller adds to a page's Content Security Policy, the same in development and in the build

/** Sources added to a page's strict Content Security Policy, such as `https://api.example.com` or `https:`. */
export interface PageCsp {
  /** Where `fetch`, `XMLHttpRequest` and WebSockets may connect (`connect-src`). */
  connect?: readonly string[];
  /** Where images load from (`img-src`). */
  img?: readonly string[];
  /** Where fonts load from (`font-src`). */
  font?: readonly string[];
  /** Where audio and video load from (`media-src`). */
  media?: readonly string[];
  /** What `<iframe>`s may show (`frame-src`); none when omitted. */
  frame?: readonly string[];
}

/** What would end the source, its directive or the policy's attribute. */
const NOT_IN_SOURCE = /[\s;,"<>]/u;

/** A shell's own directives, by name, and what the caller adds. */
interface Policy {
  directives: Record<string, readonly string[]>;
  csp?: PageCsp | undefined;
}

/** The policy's text, with the caller's sources after the shell's own. */
export function policyText({ directives, csp = {} }: Policy) {
  const merged = new Map(Object.entries(directives));
  for (const [kind, sources = []] of Object.entries(csp)) {
    const refused = sources.find((source: string) => NOT_IN_SOURCE.test(source));
    if (refused !== undefined) {
      throw new Error(`\`csp.${kind}\` takes one source in each entry, not ${JSON.stringify(refused)}`);
    }

    if (sources.length > 0) {
      const directive = `${kind}-src`;
      merged.set(directive, [...new Set([...(merged.get(directive) ?? []), ...sources])]);
    }
  }
  return [...merged].map(([name, sources]) => [name, ...sources].join(" ")).join("; ");
}
