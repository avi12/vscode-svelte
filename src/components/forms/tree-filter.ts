import type { Option, OptionGroup } from "#components/options.ts";

/**
 * The entries that match `query`, in any case, by label or detail. A group whose own label matches keeps all its
 * choices; any other keeps the choices that match, and goes when none does.
 */
export function filterOptions<Value extends string>({
  options,
  query
}: {
  options: readonly (Option<Value> | OptionGroup<Value>)[];
  query: string;
}) {
  const wanted = query.trim().toLowerCase();
  if (!wanted) {
    return options;
  }

  function isMatch({ label, detail }: { label: string; detail?: string | undefined }) {
    return `${label} ${detail ?? ""}`.toLowerCase().includes(wanted);
  }

  return options.flatMap<Option<Value> | OptionGroup<Value>>(entry => {
    if (!("options" in entry)) {
      return isMatch(entry) ? [entry] : [];
    }

    if (isMatch(entry)) {
      return [entry];
    }

    const matching = entry.options.filter(isMatch);
    return matching.length > 0
      ? [
          {
            ...entry,
            options: matching
          }
        ]
      : [];
  });
}
