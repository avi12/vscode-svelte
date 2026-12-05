/** The `aria-description` attribute (ARIA 1.3, which Svelte's types do not list yet) as one to spread: `{...ariaDescription(text)}`. */
export function ariaDescription(description: string | undefined) {
  const attributes: Record<string, string> = description === undefined ? {} : { "aria-description": description };
  return attributes;
}
